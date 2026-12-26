// The fake library: answers every request that the browser makes to Bloom Library's servers
// (Parse, Contentful, and the books' files on S3) from data that the test declared, so that a test
// runs with no server but the local dev server. The `fakeLibrary` fixture in fixtures.ts installs
// it; see "The fake library" in e2e/README.md.
//
// The site's own code does not change and cannot tell the difference: each answer has the real
// server's format (see parseQuery.ts and contentfulQuery.ts).
//
// Every request that leaves the local dev server is one of these:
// - for Parse, Contentful, S3 or the Bloom API's reading statistics: answered from the declared
//   data. A request that the fake does not know how to answer (a class, an endpoint, an
//   operator, a file it has no answer for) is a problem;
// - for a book's review comments (bloom-player asks once READ tells it who is reading):
//   answered with none;
// - for analytics, error reporting or web fonts: blocked, since nothing a test checks comes from
//   them;
// - anything else: a problem, and blocked.
// The site's own translation files (`/translations/...`), which come from the local dev server
// itself, are answered from the translations that the test declared, so that a developer's own
// translations from Crowdin do not reach a test.
// The fixture fails the test with every problem's URL and reason, so that a page that starts to
// depend on something new is noticed instead of becoming flaky.

import type { BrowserContext, Request, Route } from "@playwright/test";
import { DataSource } from "../../src/connection/DataSource";
import { parseServerHost } from "../devSite";
import {
    ContentfulQueryError,
    runContentfulEntriesQuery,
} from "./contentfulQuery";
import { getHarvesterBaseUrlFromBaseUrl } from "../../src/model/BookUrlUtils";
import {
    buildContentfulSpace,
    buildParseDatabase,
    FakeBook,
    FakeLibraryData,
    kBloomApiHost,
    kFakeContentfulImagesFolder,
    kReadingStatsEndpoints,
    kReviewCommentsHost,
    ReadingStatsEndpoint,
    readingStatsEndpointOf,
} from "./data";
import { ParseQueryError, ParseQueryParams, runParseQuery } from "./parseQuery";
import { isSupabaseRun, kSupabaseUrl, loadIntoSupabase } from "./supabase";

/** What the `fakeLibrary` fixture gives a test. */
export interface FakeLibrary {
    /** Add these books and collections (and the books' languages), and these reading statistics, to
     * the library. The browser's requests from then on are answered from everything added so far. */
    add(data: FakeLibraryData): void;
}

const kParseHost = parseServerHost(DataSource.Dev);

// The image of the site's footer, which is on Contentful's image server but is no collection's.
const kFooterImagePath = "PoweredByContentful";

// Hosts whose requests are blocked without complaint: analytics, error reporting and web fonts.
const kBlockedHosts = [
    /(^|\.)mxpnl\.com$/,
    /(^|\.)mixpanel\.com$/,
    /(^|\.)sentry\.io$/,
    /^fonts\.googleapis\.com$/,
    /^fonts\.gstatic\.com$/,
];

// A 1×1 transparent PNG, for every image that the fake answers.
const kPlaceholderPng = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
    "base64"
);
const kPlaceholderSvg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>';

type DeclaredData = Required<FakeLibraryData>;
type Answerer = (route: Route, data: DeclaredData) => Promise<void>;

/** The function that answers requests to `hostname`, if the fake stands in for that host. */
function answererFor(hostname: string): Answerer | undefined {
    if (hostname === kParseHost) return answerParse;
    if (["cdn.contentful.com", "preview.contentful.com"].includes(hostname))
        return answerContentful;
    if (hostname === "images.ctfassets.net") return answerContentfulImage;
    if (hostname === "s3.amazonaws.com") return answerS3;
    if (hostname === kBloomApiHost) return answerReadingStats;
    if (hostname === kReviewCommentsHost) return answerReviewComments;
    return undefined;
}

/**
 * Answer the browser's requests to every host but `siteHost` from the data that the returned
 * FakeLibrary is given. `problems` collects a line for each request that the fake could not
 * answer.
 */
export async function installFakeLibrary(
    context: BrowserContext,
    siteHost: string,
    problems: string[]
): Promise<FakeLibrary> {
    const data: DeclaredData = {
        books: [],
        collections: [],
        embeddingSettings: [],
        readingStats: {},
        relatedBooks: [],
        siteTranslations: {},
    };
    const recordProblem = (request: Request, reason: string) =>
        problems.push(`${request.method()} ${request.url()}\n    ${reason}`);

    // On a Supabase run, the declared data is written into the local Supabase, and each request
    // to it waits until everything declared so far is there.
    const supabaseHost = isSupabaseRun() ? new URL(kSupabaseUrl).host : "";
    let supabaseLoaded: Promise<void> = Promise.resolve();
    const loadSupabase = () => {
        if (!supabaseHost) return;
        // The records as they are now: a test may add more while this load is under way, and
        // the next load writes those.
        const db = buildParseDatabase({
            ...data,
            books: [...data.books],
            relatedBooks: [...data.relatedBooks],
        });
        supabaseLoaded = supabaseLoaded.then(() =>
            loadIntoSupabase(db).catch((error) => {
                problems.push(
                    `Writing the declared data into the local Supabase failed:\n    ${error}`
                );
            })
        );
    };
    loadSupabase();

    await context.route(
        (url) => url.host !== siteHost,
        async (route) => {
            const request = route.request();
            const hostname = new URL(request.url()).hostname;
            if (supabaseHost && new URL(request.url()).host === supabaseHost) {
                await supabaseLoaded;
                return route.continue();
            }
            if (supabaseHost && hostname === kParseHost)
                // Which requests a Supabase run still sends to Parse: the trial lists them.
                console.log(
                    `[supabase run] still asked Parse: ${request.method()} ${
                        new URL(request.url()).pathname
                    }`
                );
            if (kBlockedHosts.some((h) => h.test(hostname)))
                return route.abort("blockedbyclient");
            const answer = answererFor(hostname);
            if (!answer) {
                recordProblem(
                    request,
                    "The fake library does not stand in for this host, and a test that uses it " +
                        "reaches no other server."
                );
                return route.abort("blockedbyclient");
            }
            if (request.method() === "OPTIONS")
                return route.fulfill({
                    status: 204,
                    headers: corsHeaders(request),
                });
            try {
                await answer(route, data);
            } catch (error) {
                if (
                    !(error instanceof ParseQueryError) &&
                    !(error instanceof ContentfulQueryError) &&
                    !(error instanceof UnansweredRequest)
                )
                    throw error;
                recordProblem(request, error.message);
                await route.fulfill({
                    status: 500,
                    headers: corsHeaders(request),
                    body: `The fake library cannot answer this request: ${error.message}`,
                });
            }
        }
    );

    await context.route(
        (url) =>
            url.host === siteHost && url.pathname.startsWith("/translations/"),
        (route) => answerSiteTranslation(route, data)
    );

    return {
        add: (more) => {
            data.books.push(...(more.books ?? []));
            data.collections.push(...(more.collections ?? []));
            data.embeddingSettings.push(...(more.embeddingSettings ?? []));
            for (const [language, strings] of Object.entries(
                more.siteTranslations ?? {}
            ))
                data.siteTranslations[language] = {
                    ...data.siteTranslations[language],
                    ...strings,
                };
            data.relatedBooks.push(...(more.relatedBooks ?? []));
            for (const [endpoint, rows] of Object.entries(
                more.readingStats ?? {}
            ) as [ReadingStatsEndpoint, typeof rows][])
                data.readingStats[endpoint] = [
                    ...(data.readingStats[endpoint] ?? []),
                    ...(rows ?? []),
                ];
            loadSupabase();
        },
    };
}

/** A request that the fake has no answer for. */
class UnansweredRequest extends Error {}

// The page's origin differs from each server's, so every answer lets the page read it.
function corsHeaders(request: Request): Record<string, string> {
    return {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
        "Access-Control-Allow-Headers":
            request.headers()["access-control-request-headers"] ?? "*",
    };
}

async function answerParse(route: Route, data: DeclaredData) {
    const request = route.request();
    const url = new URL(request.url());
    const match = /^\/parse\/classes\/([^/]+)$/.exec(url.pathname);
    if (!match)
        throw new UnansweredRequest(
            `The fake Parse server answers only queries of a class (/parse/classes/<class>).`
        );
    const className = match[1];
    let params: ParseQueryParams & { _method?: string };
    if (request.method() === "GET") {
        params = {};
        for (const [name, value] of url.searchParams)
            (params as Record<string, unknown>)[name] =
                name === "where" ? JSON.parse(value) : value;
    } else if (request.method() === "POST") {
        // A query too long for an address is a POST that says it is a GET.
        params = request.postDataJSON() ?? {};
        if (params._method !== "GET")
            throw new UnansweredRequest(
                `The fake Parse server does not write: this POST creates a ${className} record.`
            );
        delete params._method;
    } else
        throw new UnansweredRequest(
            `The fake Parse server does not write: ${request.method()} of a ${className} record.`
        );
    const db = buildParseDatabase(data);
    if (!(className in db))
        throw new UnansweredRequest(
            `The fake Parse server holds no "${className}" records.`
        );
    await route.fulfill({
        status: 200,
        headers: corsHeaders(request),
        contentType: "application/json; charset=utf-8",
        body: JSON.stringify(runParseQuery(db, className, params)),
    });
}

async function answerContentful(route: Route, data: DeclaredData) {
    const request = route.request();
    const url = new URL(request.url());
    if (
        request.method() !== "GET" ||
        !/^\/spaces\/[^/]+\/environments\/[^/]+\/entries$/.test(url.pathname)
    )
        throw new UnansweredRequest(
            `The fake Contentful answers only queries of entries (GET /spaces/<space>/environments/<env>/entries).`
        );
    const answer = runContentfulEntriesQuery(
        buildContentfulSpace(data),
        url.searchParams
    );
    await route.fulfill({
        status: 200,
        headers: corsHeaders(request),
        contentType: "application/vnd.contentful.delivery.v1+json",
        body: JSON.stringify(answer),
    });
}

async function answerContentfulImage(route: Route) {
    const url = new URL(route.request().url());
    if (
        !url.pathname.includes(kFooterImagePath) &&
        !`//${url.host}${url.pathname}`.startsWith(kFakeContentfulImagesFolder)
    )
        throw new UnansweredRequest(
            `The fake Contentful has no asset at this address.`
        );
    await route.fulfill({
        status: 200,
        contentType: "image/svg+xml",
        body: kPlaceholderSvg,
    });
}

/** The fake book whose folder holds the file at `url`: its upload folder or the harvester's. */
function bookOfFile(url: string, books: FakeBook[]): FakeBook | undefined {
    const lower = url.toLowerCase();
    return books.find((book) =>
        [
            book.baseUrl,
            getHarvesterBaseUrlFromBaseUrl(book.baseUrl, false),
        ].some((folder) => folder && lower.startsWith(folder.toLowerCase()))
    );
}

/** A file of a fake book: its thumbnails are answered with a placeholder image. */
async function answerS3(route: Route, data: DeclaredData) {
    const request = route.request();
    const book = bookOfFile(request.url(), data.books);
    if (!book)
        throw new UnansweredRequest(
            `This is no fake book's file; the fake library answers only for books that the test declared.`
        );
    // The harvester's thumbnails/thumbnail-256.png, or the legacy thumbnail-256.png in the upload.
    // The upload folder's path writes its slashes as %2f.
    if (!/(\/|%2f)thumbnail-\d+\.png$/i.test(new URL(request.url()).pathname))
        throw new UnansweredRequest(
            `The fake library has no answer yet for this file of "${book.title}"; it answers only for thumbnails.`
        );
    await route.fulfill({
        status: 200,
        headers: corsHeaders(request),
        contentType: "image/png",
        body: kPlaceholderPng,
    });
}

/** A question to the Bloom API's reading statistics: answered with the rows that the test declared
 * for that endpoint, whatever the filter. */
async function answerReadingStats(route: Route, data: DeclaredData) {
    const request = route.request();
    const endpoint = readingStatsEndpointOf(new URL(request.url()));
    if (request.method() !== "POST" || !endpoint)
        throw new UnansweredRequest(
            `The fake Bloom API answers only questions about reading statistics (POST /v1/stats/reading/<${kReadingStatsEndpoints.join(
                "|"
            )}>).`
        );
    await route.fulfill({
        status: 200,
        headers: corsHeaders(request),
        contentType: "application/json; charset=utf-8",
        body: JSON.stringify({ stats: data.readingStats[endpoint] ?? [] }),
    });
}

/**
 * A file of the site's translations into one language (`/translations/<language>/BloomLibrary.org/
 * <file>`, GetLocalizations.ts), in Crowdin's format (Chrome JSON). The site merges the strings of
 * every file, so each file of a language holds every string that the test declared for it. A
 * language with no declared strings has no files: the fake answers 404, and the site keeps its
 * text in English.
 */
async function answerSiteTranslation(route: Route, data: DeclaredData) {
    const { pathname } = new URL(route.request().url());
    const language = /^\/translations\/([^/]+)\/BloomLibrary\.org\/[^/]+$/.exec(
        pathname
    )?.[1];
    const strings = language ? data.siteTranslations[language] : undefined;
    if (!strings) return route.fulfill({ status: 404 });
    await route.fulfill({
        status: 200,
        contentType: "application/json; charset=utf-8",
        body: JSON.stringify(
            Object.fromEntries(
                Object.entries(strings).map(([id, message]) => [
                    id,
                    { message },
                ])
            )
        ),
    });
}

/** bloom-player's question for a book's review comments (reviewApi.ts in bloom-player): answered
 * with no comments, in the reviewComments function's format. The fake answers nothing that would
 * write a comment. */
async function answerReviewComments(route: Route) {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (
        request.method() !== "GET" ||
        !/^\/functions\/v1\/reviewComments\/[^/]+$/.test(pathname)
    )
        throw new UnansweredRequest(
            "The fake review-comments server answers only a question for a book's comments (GET /functions/v1/reviewComments/<book>), and holds none."
        );
    await route.fulfill({
        status: 200,
        headers: corsHeaders(request),
        contentType: "application/json; charset=utf-8",
        body: JSON.stringify({ threads: [] }),
    });
}
