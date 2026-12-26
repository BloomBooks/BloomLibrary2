// What the fake library does with a write: it refuses and reports every write unless the test
// turned on writes of its books, and even then it changes only a book that the test declared, for
// the made-up user that the test signed in, in the test's own memory. A write to any other server
// is blocked and reported whatever the test turned on.
//
// These tests check the guard that keeps the tests that change books (bulkEdit.e2e.ts) away from
// every real database. Each sends a stray write from the page and takes the problem that the fake
// recorded, so that the expected problem does not fail the test.

import { expect, test } from "./fixtures";
import { fakeBook, fakeUser } from "./fakeLibrary/data";
import { openBulkEditPage } from "./helpers/bulkEditPage";
import { bookChangeUrl, sendBookChangeFromPage } from "./helpers/parseWrites";

test.use({ serviceWorkers: "block" });

const kMadeUpParseHost = "parse.made-up-host.invalid";
const kNewPublisher = { publisher: "Made-up Publisher" };

test.describe("The fake library's writes", () => {
    const book = fakeBook({ title: "A declared book" });
    const moderator = fakeUser({ moderator: true });

    test.beforeEach(async ({ page, fakeLibrary }) => {
        fakeLibrary.add({ books: [book] });
        await fakeLibrary.signIn(moderator);
        await openBulkEditPage(page);
    });

    test("with writes on, a write to a Parse server that the fake does not stand in for is blocked and reported", async ({
        page,
        fakeLibrary,
    }) => {
        fakeLibrary.acceptBookWrites();
        const change = {
            host: kMadeUpParseHost,
            objectId: book.objectId,
            fields: kNewPublisher,
            sessionToken: moderator.sessionToken,
        };

        const outcome = await sendBookChangeFromPage(page, change);

        expect(outcome.error, "The write reached a server").toBeDefined();
        const problems = fakeLibrary.takeProblems();
        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain(`PUT ${bookChangeUrl(change)}`);
        expect(problems[0]).toContain("does not stand in for this host");
        expect(fakeLibrary.bookWrites()).toEqual([]);
    });

    test("without writes on, a change of a declared book is refused and reported", async ({
        page,
        fakeLibrary,
    }) => {
        const outcome = await sendBookChangeFromPage(page, {
            objectId: book.objectId,
            fields: kNewPublisher,
            sessionToken: moderator.sessionToken,
        });

        expect(outcome.status).toBe(500);
        const problems = fakeLibrary.takeProblems();
        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain("did not turn on writes");
        expect(fakeLibrary.savedBook(book)).toEqual(book);
    });

    test("with writes on, a change of a book that the test did not declare is refused and reported", async ({
        page,
        fakeLibrary,
    }) => {
        fakeLibrary.acceptBookWrites();

        const outcome = await sendBookChangeFromPage(page, {
            objectId: "BnotDeclared",
            fields: kNewPublisher,
            sessionToken: moderator.sessionToken,
        });

        expect(outcome.status).toBe(500);
        const problems = fakeLibrary.takeProblems();
        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain("holds no book BnotDeclared");
        expect(fakeLibrary.bookWrites()).toEqual([]);
    });

    test("with writes on, a change without the signed-in user's session token is refused and reported", async ({
        page,
        fakeLibrary,
    }) => {
        fakeLibrary.acceptBookWrites();

        const outcome = await sendBookChangeFromPage(page, {
            objectId: book.objectId,
            fields: kNewPublisher,
        });

        expect(outcome.status).toBe(500);
        const problems = fakeLibrary.takeProblems();
        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain("session token");
        expect(fakeLibrary.savedBook(book)).toEqual(book);
    });

    test("with writes on, a change of a declared book with the user's session token is made in the test's memory", async ({
        page,
        fakeLibrary,
    }) => {
        fakeLibrary.acceptBookWrites();

        const outcome = await sendBookChangeFromPage(page, {
            objectId: book.objectId,
            fields: kNewPublisher,
            sessionToken: moderator.sessionToken,
        });

        expect(outcome.status).toBe(200);
        expect(fakeLibrary.savedBook(book)).toEqual({
            ...book,
            ...kNewPublisher,
            updatedAt: expect.any(String),
        });
        expect(fakeLibrary.bookWrites()).toEqual([
            {
                objectId: book.objectId,
                title: book.title,
                fields: kNewPublisher,
            },
        ]);
    });
});
