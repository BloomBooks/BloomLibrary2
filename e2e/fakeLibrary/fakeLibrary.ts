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
// - for Firebase's sign-in service: answered for the made-up user that the test signed in, and a
//   problem otherwise; for Gravatar: no picture, as Gravatar answers for an email that it does not
//   know;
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
//
// The fake writes nothing anywhere but in the test's own memory. It refuses every write, unless the
// test turned on writes of books (acceptBookWrites); then it changes a book that the test declared,
// when the request carries the session token of the made-up user that the test signed in, and
// refuses any other write. No request reaches a real server either way.

import type { BrowserContext, Request, Route } from "@playwright/test";
import { DataSource } from "../../src/connection/DataSource";
import { kFirebaseApiKey, parseServerHost } from "../devSite";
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
    FakeUser,
    kBloomApiHost,
    kFakeContentfulImagesFolder,
    kReadingStatsEndpoints,
    kReviewCommentsHost,
    ReadingStatsEndpoint,
    ReadingStatsRow,
    readingStatsEndpointOf,
} from "./data";
import { ParseQueryError, ParseQueryParams, runParseQuery } from "./parseQuery";

/** One change of a book that the fake accepted: the fields that the request set. */
export interface FakeBookWrite {
    objectId: string;
    title: string;
    fields: Record<string, unknown>;
}

/** What the `fakeLibrary` fixture gives a test. */
export interface FakeLibrary {
    /** Add these books and collections (and the books' languages), and these reading statistics, to
     * the library. The browser's requests from then on are answered from everything added so far. */
    add(data: FakeLibraryData): void;
    /**
     * Make the browser sign in as this made-up user on every page that it opens from now on, as a
     * browser does that a person signed in on: Firebase finds the user that it stored, and the site
     * hands Firebase's token to Parse. The fake answers both for this user only.
     */
    signIn(user: FakeUser): Promise<void>;
    /**
     * Let the fake Parse server change the books that the test declared, in the test's memory only.
     * A write is accepted only when it is a PUT of a declared book with the session token of the
     * signed-in made-up user; any other write is still a problem that fails the test. The test must
     * block service workers (`test.use({ serviceWorkers: "block" })`), since Playwright's routes may
     * not see a service worker's requests.
     */
    acceptBookWrites(): void;
    /** The book as the fake holds it now, with every change that was written to it. */
    savedBook(book: FakeBook): FakeBook;
    /** Every change of a book that the fake accepted so far, in the order the requests came. */
    bookWrites(): FakeBookWrite[];
    /**
     * The problems recorded so far, which no longer fail the test. Only a test of the fake itself
     * takes them, to check that it refused and reported a request.
     */
    takeProblems(): string[];
}

const kParseHost = parseServerHost(DataSource.Dev);

/** Firebase's sign-in service, which the site asks about the signed-in user. */
const kFirebaseAuthHost = "identitytoolkit.googleapis.com";

/** Gravatar, where the user menu looks for the signed-in user's picture (react-avatar). */
const kGravatarHost = "secure.gravatar.com";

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

/** What the fake holds: the declared data, and what the test turned on. */
interface FakeState {
    data: DeclaredData;
    /** The made-up users that the test signed in. */
    users: FakeUser[];
    acceptsBookWrites: boolean;
    bookWrites: FakeBookWrite[];
}

type Answerer = (route: Route, state: FakeState) => Promise<void>;

/** The function that answers requests to `hostname`, if the fake stands in for that host. */
function answererFor(hostname: string): Answerer | undefined {
    if (hostname === kParseHost) return answerParse;
    if (["cdn.contentful.com", "preview.contentful.com"].includes(hostname))
        return answerContentful;
    if (hostname === "images.ctfassets.net") return answerContentfulImage;
    if (hostname === "s3.amazonaws.com") return answerS3;
    if (hostname === kBloomApiHost) return answerReadingStats;
    if (hostname === kFirebaseAuthHost) return answerFirebaseAuth;
    if (hostname === kGravatarHost) return answerGravatar;
    if (hostname === kReviewCommentsHost) return answerReviewComments;
    return undefined;
}

/**
 * Answer the browser's requests to every origin but `siteOrigin` from the data that the returned
 * FakeLibrary is given. `problems` collects a line for each request that the fake could not
 * answer. `serviceWorkersBlocked` says whether the test's browser blocks service workers, which
 * acceptBookWrites requires.
 */
export async function installFakeLibrary(
    context: BrowserContext,
    siteOrigin: string,
    problems: string[],
    serviceWorkersBlocked: boolean
): Promise<FakeLibrary> {
    const siteHost = new URL(siteOrigin).host;
    const state: FakeState = {
        data: {
            books: [],
            collections: [],
            embeddingSettings: [],
            readingStats: {},
            relatedBooks: [],
            siteTranslations: {},
        },
        users: [],
        acceptsBookWrites: false,
        bookWrites: [],
    };
    const { data } = state;
    const recordProblem = (request: Request, reason: string) =>
        problems.push(`${request.method()} ${request.url()}\n    ${reason}`);

    await context.route(
        (url) => url.host !== siteHost,
        async (route) => {
            const request = route.request();
            const hostname = new URL(request.url()).hostname;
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
                await answer(route, state);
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

    const findBook = (objectId: string): FakeBook => {
        const book = data.books.find((b) => b.objectId === objectId);
        if (!book)
            throw new Error(
                `The fake library holds no book ${objectId}; the test did not add it.`
            );
        return book;
    };
    await context.route(
        (url) =>
            url.host === siteHost && url.pathname.startsWith("/translations/"),
        (route) => answerSiteTranslation(route, data)
    );

    return {
        add: (more) => {
            // The fake keeps its own copy of each book, which writes change.
            data.books.push(
                ...(more.books ?? []).map((b) => structuredClone(b))
            );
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
            ) as [ReadingStatsEndpoint, ReadingStatsRow[] | undefined][])
                data.readingStats[endpoint] = [
                    ...(data.readingStats[endpoint] ?? []),
                    ...(rows ?? []),
                ];
        },
        signIn: async (user) => {
            state.users.push(user);
            // The site starts Firebase, which finds the stored user, only when this cookie says
            // that someone signed in (initializeFirebase in src/authentication/firebase/firebase.ts).
            await context.addCookies([
                { name: "loggedIn", value: "true", url: siteOrigin },
            ]);
            await context.addInitScript(
                ({ origin, key, value }) => {
                    if (window.location.origin === origin)
                        window.localStorage.setItem(key, value);
                },
                {
                    origin: siteOrigin,
                    key: `firebase:authUser:${kFirebaseApiKey}:[DEFAULT]`,
                    value: JSON.stringify(storedFirebaseUser(user)),
                }
            );
        },
        acceptBookWrites: () => {
            if (!serviceWorkersBlocked)
                throw new Error(
                    `A test that turns on the fake library's writes must block service workers, ` +
                        `whose requests Playwright's routes may not see: ` +
                        `test.use({ serviceWorkers: "block" }).`
                );
            state.acceptsBookWrites = true;
        },
        savedBook: (book) => structuredClone(findBook(book.objectId)),
        bookWrites: () => structuredClone(state.bookWrites),
        takeProblems: () => problems.splice(0),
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

async function fulfillJson(route: Route, body: unknown) {
    await route.fulfill({
        status: 200,
        headers: corsHeaders(route.request()),
        contentType: "application/json; charset=utf-8",
        body: JSON.stringify(body),
    });
}

/**
 * The user as Firebase stores a signed-in user in the browser (UserImpl.toJSON in @firebase/auth),
 * with a token that stays good for a day, so that Firebase does not ask for a new one.
 */
function storedFirebaseUser(user: FakeUser) {
    const now = Date.now();
    return {
        uid: user.firebaseUid,
        email: user.email,
        emailVerified: true,
        isAnonymous: false,
        providerData: [
            {
                providerId: "password",
                uid: user.email,
                email: user.email,
                displayName: null,
                phoneNumber: null,
                photoURL: null,
            },
        ],
        stsTokenManager: {
            refreshToken: `made-up-refresh-token-${user.objectId}`,
            accessToken: user.firebaseIdToken,
            expirationTime: now + 24 * 60 * 60 * 1000,
        },
        createdAt: String(now),
        lastLoginAt: String(now),
        apiKey: kFirebaseApiKey,
        appName: "[DEFAULT]",
    };
}

/** The signed-in made-up user that `matches`, or a problem. */
function signedInUser(
    state: FakeState,
    matches: (user: FakeUser) => boolean,
    what: string
): FakeUser {
    const user = state.users.find(matches);
    if (!user)
        throw new UnansweredRequest(
            `${what} names no made-up user that the test signed in (FakeLibrary.signIn).`
        );
    return user;
}

/** Firebase's account lookup, which Firebase sends when it finds a stored user. */
async function answerFirebaseAuth(route: Route, state: FakeState) {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== "POST" || url.pathname !== "/v1/accounts:lookup")
        throw new UnansweredRequest(
            `The fake Firebase answers only the lookup of the signed-in user (POST /v1/accounts:lookup).`
        );
    const { idToken } = request.postDataJSON() ?? {};
    const user = signedInUser(
        state,
        (u) => u.firebaseIdToken === idToken,
        "This Firebase token"
    );
    await fulfillJson(route, {
        kind: "identitytoolkit#GetAccountInfoResponse",
        users: [
            {
                localId: user.firebaseUid,
                email: user.email,
                emailVerified: true,
                passwordHash: "UkVEQUNURUQ=",
                providerUserInfo: [
                    {
                        providerId: "password",
                        federatedId: user.email,
                        email: user.email,
                        rawId: user.email,
                    },
                ],
                validSince: "1735689600",
                lastLoginAt: "1735689600000",
                createdAt: "1735689600000",
            },
        ],
    });
}

/** A user's picture on Gravatar: none, as Gravatar answers for an email that it does not know
 * (the site asks with `d=404`), so the user menu shows the user's initials. */
async function answerGravatar(route: Route) {
    const request = route.request();
    if (
        request.method() !== "GET" ||
        !/^\/avatar\//.test(new URL(request.url()).pathname)
    )
        throw new UnansweredRequest(
            `The fake Gravatar answers only a request for a user's picture (GET /avatar/<hash>).`
        );
    await route.fulfill({ status: 404, headers: corsHeaders(request) });
}

async function answerParse(route: Route, state: FakeState) {
    const request = route.request();
    const url = new URL(request.url());
    const bookWrite = /^\/parse\/classes\/books\/([^/]+)$/.exec(url.pathname);
    if (bookWrite) return writeBook(route, state, bookWrite[1]);
    if (url.pathname === "/parse/functions/bloomLink")
        return answerBloomLink(route, state);
    if (url.pathname === "/parse/users") return answerParseLogin(route, state);
    if (url.pathname === "/parse/roles") return answerRoles(route, state);
    const match = /^\/parse\/classes\/([^/]+)$/.exec(url.pathname);
    if (!match)
        throw new UnansweredRequest(
            `The fake Parse server answers only queries of a class (/parse/classes/<class>), a ` +
                `made-up user's sign-in, and writes of a book when the test turned them on.`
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
    const db = buildParseDatabase(state.data);
    if (!(className in db))
        throw new UnansweredRequest(
            `The fake Parse server holds no "${className}" records.`
        );
    await fulfillJson(route, runParseQuery(db, className, params));
}

/**
 * A change of one book: accepted only when the test turned on writes, the book is one that the
 * test declared, and the request carries a signed-in made-up user's session token. The change is
 * made to the fake's own copy of the book, as Parse makes it: the fields that the request sets
 * replace the book's, and its `updatedAt` moves on.
 */
async function writeBook(route: Route, state: FakeState, objectId: string) {
    const request = route.request();
    if (request.method() !== "PUT")
        throw new UnansweredRequest(
            `The fake Parse server does not write: ${request.method()} of a book.`
        );
    if (!state.acceptsBookWrites)
        throw new UnansweredRequest(
            `The fake Parse server does not write: this PUT changes a book, and the test did not ` +
                `turn on writes (FakeLibrary.acceptBookWrites).`
        );
    const sessionToken = request.headers()["x-parse-session-token"];
    signedInUser(
        state,
        (u) => u.sessionToken === sessionToken,
        "The PUT's session token"
    );
    const book = state.data.books.find((b) => b.objectId === objectId);
    if (!book)
        throw new UnansweredRequest(
            `The fake Parse server holds no book ${objectId}: a test changes only the books that it ` +
                `declared.`
        );
    const fields = (request.postDataJSON() ?? {}) as Record<string, unknown>;
    for (const [name, value] of Object.entries(fields))
        if (value && typeof value === "object" && "__op" in value)
            throw new UnansweredRequest(
                `The fake Parse server does not support the operation ${JSON.stringify(
                    value
                )} on the field "${name}".`
            );
    const updatedAt = new Date().toISOString();
    Object.assign(book, fields, { updatedAt });
    state.bookWrites.push({ objectId, title: book.title, fields });
    await fulfillJson(route, { updatedAt });
}

/** Parse's cloud function that links a Firebase user to a Parse user, for a made-up user. */
async function answerBloomLink(route: Route, state: FakeState) {
    const { token, id } = route.request().postDataJSON() ?? {};
    signedInUser(
        state,
        (u) => u.firebaseIdToken === token && u.email === id,
        "This bloomLink call"
    );
    await fulfillJson(route, { result: "linked" });
}

/** Parse's login of a Firebase user, which gives the site the made-up user's session token. */
async function answerParseLogin(route: Route, state: FakeState) {
    const request = route.request();
    if (request.method() !== "POST")
        throw new UnansweredRequest(
            `The fake Parse server does not answer ${request.method()} of users.`
        );
    const bloom = request.postDataJSON()?.authData?.bloom ?? {};
    const user = signedInUser(
        state,
        (u) => u.firebaseIdToken === bloom.token && u.email === bloom.id,
        "This Parse login"
    );
    await fulfillJson(route, {
        objectId: user.objectId,
        username: user.email,
        email: user.email,
        sessionToken: user.sessionToken,
        createdAt: "2025-01-01T00:00:00.000Z",
        updatedAt: "2025-01-01T00:00:00.000Z",
    });
}

/** Parse's question whether a user is in the "moderator" role. */
async function answerRoles(route: Route, state: FakeState) {
    const request = route.request();
    const whereText = new URL(request.url()).searchParams.get("where");
    const where = whereText ? JSON.parse(whereText) : {};
    if (request.method() !== "GET" || where.name !== "moderator")
        throw new UnansweredRequest(
            `The fake Parse server answers only whether a user is a moderator (GET /parse/roles ` +
                `where name is "moderator").`
        );
    const user = signedInUser(
        state,
        (u) => u.objectId === where.users?.objectId,
        "This question about the moderator role"
    );
    await fulfillJson(route, {
        results: user.moderator
            ? [
                  {
                      objectId: "Rmoderator",
                      name: "moderator",
                      createdAt: "2025-01-01T00:00:00.000Z",
                      updatedAt: "2025-01-01T00:00:00.000Z",
                  },
              ]
            : [],
    });
}

async function answerContentful(route: Route, state: FakeState) {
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
        buildContentfulSpace(state.data),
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
async function answerS3(route: Route, state: FakeState) {
    const request = route.request();
    const book = bookOfFile(request.url(), state.data.books);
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
async function answerReadingStats(route: Route, state: FakeState) {
    const request = route.request();
    const endpoint = readingStatsEndpointOf(new URL(request.url()));
    if (request.method() !== "POST" || !endpoint)
        throw new UnansweredRequest(
            `The fake Bloom API answers only questions about reading statistics (POST /v1/stats/reading/<${kReadingStatsEndpoints.join(
                "|"
            )}>).`
        );
    await fulfillJson(route, {
        stats: state.data.readingStats[endpoint] ?? [],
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
