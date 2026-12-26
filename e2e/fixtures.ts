import { test as base, expect } from "@playwright/test";
import type { Request } from "@playwright/test";
import {
    DataSource,
    getDataSourceForHostname,
} from "../src/connection/DataSource";
import { kDevSiteBaseUrl, parseServerHost } from "./devSite";
import {
    BookState,
    countMadeBooks,
    deleteBooksLeftBehind,
    deleteDevBook,
    findHarvestedDevBookWithPdf,
    HarvestedBookWanted,
    HarvestedDevBook,
    MadeBook,
    makeDevBook,
    signInToDevParse,
    signOutOfDevParse,
} from "./helpers/devBooks";
import type { TestAccount } from "./helpers/account";
import { FakeLibrary, installFakeLibrary } from "./fakeLibrary/fakeLibrary";

// Every test imports `test` and `expect` from here, not from @playwright/test, so that the guard
// below runs for every test.
//
// The guard keeps the tests away from production's books. It refuses a run whose base address the
// site would serve with production's data (getDataSourceForHostname, the site's own rule). Then it
// watches every request that the test's browser sends, and fails the test that sent one that
// reads or writes production's books:
// - any request to production's parse server, which it also aborts;
// - a request to the Bloom API's books (api.bloomlibrary.org/v1/books), which serves dev and
//   production alike, without the env=dev that the site adds for dev.
// The Bloom API's reading statistics have no dev copy, so the site reads production's; those are
// left alone.
// The guard listens to requests rather than relying on its route alone, because a route that a
// test or helper adds later takes priority over this one.

const kProductionParseServerHost = parseServerHost(DataSource.Prod);

function readsOrWritesProductionBooks(request: Request): boolean {
    const url = new URL(request.url());
    if (url.hostname === kProductionParseServerHost) return true;
    return (
        url.hostname.endsWith("api.bloomlibrary.org") &&
        url.pathname.includes("/books") &&
        url.searchParams.get("env") !== "dev"
    );
}

/** What the `devBooks` fixture gives a test. */
export interface DevBooks {
    /** Write a book on dev in this state, owned by `owner` (the ordinary test account, `tester`, by
     * default); see helpers/devBooks.ts. */
    make(state: BookState, owner?: TestAccount): Promise<MadeBook>;
    /** A book that dev's harvester processed, with a PDF, that someone other than the test account
     * uploaded: a made book can borrow its files, and a test can use it as a book that the test
     * account does not own. */
    findHarvestedBookWithPdf(
        wanted?: HarvestedBookWanted
    ): Promise<HarvestedDevBook>;
}

type DevParseSession = Awaited<ReturnType<typeof signInToDevParse>>;

export const test = base.extend<{
    devOnlyGuard: void;
    devBooks: DevBooks;
    fakeLibrary: FakeLibrary;
}>({
    // Answers every request to Parse, Contentful, S3 and the Bloom API's reading statistics from the
    // data that the test adds, and lets no request reach any other server but the local dev server
    // (fakeLibrary/fakeLibrary.ts). A request that it cannot answer fails the test, which names it,
    // and so does any write, unless the test turned on writes of the books that it declared.
    fakeLibrary: async (
        { context, baseURL, serviceWorkers },
        giveToTest,
        testInfo
    ) => {
        const problems: string[] = [];
        const library = await installFakeLibrary(
            context,
            new URL(baseURL ?? "").origin,
            problems,
            serviceWorkers === "block"
        );
        await giveToTest(library);
        if (problems.length > 0)
            throw new Error(
                `The page made requests that the fake library could not answer. ${testInfo.title}:\n` +
                    problems.join("\n")
            );
    },
    // Signs in to dev's parse server as the test account, and as any other account that owns a
    // book that the test makes, and deletes those books when the test ends, whether it passed or
    // not. Before an account's first book, it deletes any of that account's books that a stopped
    // run left behind. A test that has no password skips here, as signing in does.
    // (Its second parameter is Playwright's `use`, named otherwise so that the React hook rule
    // leaves it alone.)
    devBooks: async ({}, giveToTest) => {
        const sessions = new Map<TestAccount, DevParseSession>();
        const made: { book: MadeBook; session: DevParseSession }[] = [];
        const sessionOf = async (
            account: TestAccount
        ): Promise<DevParseSession> => {
            let session = sessions.get(account);
            if (!session) {
                session = await signInToDevParse(account);
                sessions.set(account, session);
                await deleteBooksLeftBehind(session);
            }
            return session;
        };
        try {
            const testerSession = await sessionOf("tester");
            await giveToTest({
                make: async (state, owner = "tester") => {
                    const session = await sessionOf(owner);
                    const book = await makeDevBook(session, state);
                    made.push({ book, session });
                    return book;
                },
                findHarvestedBookWithPdf: (wanted) =>
                    findHarvestedDevBookWithPdf(testerSession, wanted),
            });
        } finally {
            try {
                // Every book gets its delete, even when another's fails.
                const deletes = await Promise.allSettled(
                    made.map(({ book, session }) =>
                        deleteDevBook(session, book.id)
                    )
                );
                const left = await countMadeBooks(
                    made.map(({ book }) => book.id)
                );
                if (left > 0)
                    throw new Error(
                        `${left} of the books that this test made are still on dev after ` +
                            `deleting them. ${deletes
                                .map((result) =>
                                    result.status === "rejected"
                                        ? String(result.reason)
                                        : ""
                                )
                                .join(" ")}`
                    );
            } finally {
                await Promise.allSettled(
                    [...sessions.values()].map((session) =>
                        signOutOfDevParse(session)
                    )
                );
            }
        }
    },
    devOnlyGuard: [
        async ({ context, baseURL }, use, testInfo) => {
            const hostname = new URL(baseURL ?? "").hostname;
            if (getDataSourceForHostname(hostname) !== DataSource.Dev)
                throw new Error(
                    `The end-to-end tests run only against dev.bloomlibrary.org's data. The site ` +
                        `serves ${baseURL} with production's data; use ${kDevSiteBaseUrl}.`
                );

            const productionRequests: string[] = [];
            context.on("request", (request) => {
                if (readsOrWritesProductionBooks(request))
                    productionRequests.push(
                        `${request.method()} ${request.url()}`
                    );
            });
            await context.route(
                (url) => url.hostname === kProductionParseServerHost,
                (route) => route.abort("blockedbyclient")
            );

            await use();

            if (productionRequests.length > 0)
                throw new Error(
                    `The browser sent requests for production's books, which the suite must ` +
                        `never touch. ${testInfo.title}:\n` +
                        productionRequests.join("\n")
                );
        },
        { auto: true },
    ],
});

export { expect };
