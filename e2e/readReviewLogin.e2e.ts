import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { fakeBook } from "./fakeLibrary/data";
import { serveTestBook, testBookBaseUrl } from "./helpers/harvestedFiles";
import { openReadViewByAddress } from "./helpers/readView";

// READ tells bloom-player who is signed in, so that they can comment on the book. bloom-player's
// own tests cover commenting (e2e/review.spec.ts in the bloom-player repo).

/** Collect the messages of this type that the site sends to the player from now on. */
async function collectReviewLogins(page: Page): Promise<() => Promise<any[]>> {
    await page.addInitScript(() => {
        // This runs in the player's iframe too, and it is there that the messages arrive.
        window.addEventListener("message", (event) => {
            if (!String(event.data).includes('"reviewLogin"')) return;
            const top = window.top as any;
            (top.reviewLogins = top.reviewLogins ?? []).push(event.data);
        });
    });
    return async () =>
        (
            await page.evaluate(() => (window as any).reviewLogins ?? [])
        ).map((m: string) => JSON.parse(m));
}

/**
 * Make the site take this person as signed in, with no server: sets what the site itself sets
 * when a sign-in succeeds.
 */
async function pretendToSignIn(page: Page, email: string): Promise<void> {
    await page.evaluate(async (email) => {
        // The dev server gives the test the same modules that the site is running.
        const load = (path: string) => import(path);
        const { getConnection } = await load(
            "/src/connection/ParseServerConnection.ts"
        );
        const { LoggedInUser, User } = await load(
            "/src/connection/LoggedInUser.ts"
        );
        getConnection().headers["X-Parse-Session-Token"] = "a-token";
        LoggedInUser.current = new User({
            objectId: "reader",
            sessionId: "a-token",
            email,
            username: email,
            moderator: false,
        });
    }, email);
}

/** Ask who is reading, as the player does when it opens a book. */
async function askAsPlayer(
    page: Page,
    book: { bookInstanceId: string; bookUrl: string }
): Promise<void> {
    const player = page.frames().find((f) => f.url().includes("bloomplayer"))!;
    await player.evaluate(
        (book) =>
            window.parent.postMessage(
                JSON.stringify({
                    messageType: "requestReviewLogin",
                    ...book,
                }),
                "*"
            ),
        book
    );
}

for (const { draft, isTold } of [
    { draft: true, isTold: true },
    { draft: false, isTold: false },
])
    test(`READ ${
        isTold ? "tells" : "does not tell"
    } the player who is reading ${
        draft ? "a draft" : "someone else's book"
    }`, async ({ page, context, fakeLibrary }) => {
        const getLogins = await collectReviewLogins(page);
        const bookInstanceId = randomUUID();
        const book = fakeBook({
            title: "Quiz",
            fields: {
                bookInstanceId,
                baseUrl: testBookBaseUrl(bookInstanceId),
                draft,
            },
        });
        fakeLibrary.add({ books: [book] });
        await serveTestBook(context, {
            bookInstanceId,
            folder: "quiz",
            title: "Quiz",
        });
        await openReadViewByAddress(page, book.objectId as string);
        await askAsPlayer(page, {
            bookInstanceId,
            bookUrl: "https://s3.amazonaws.com/quiz/index.htm",
        });
        await pretendToSignIn(page, "reader@example.com");

        if (isTold)
            await expect
                .poll(async () => (await getLogins()).pop())
                .toEqual({
                    messageType: "reviewLogin",
                    sessionToken: "a-token",
                    email: "reader@example.com",
                    parseEnvironment: "dev",
                    bookId: book.objectId,
                    bookInstanceId,
                    apiUrl:
                        "https://mwatyhkxsprxgnkcbalq.supabase.co/functions/v1",
                });
        else {
            await page.waitForTimeout(1000);
            for (const login of await getLogins())
                expect(login.sessionToken).toBeUndefined();
        }
    });

test("READ tells the player which upload a link in the book opens", async ({
    page,
    context,
    fakeLibrary,
}) => {
    const getLogins = await collectReviewLogins(page);
    const [bookInstanceId, linkedInstanceId] = [randomUUID(), randomUUID()];
    const book = fakeBook({
        title: "Quiz",
        fields: { bookInstanceId, baseUrl: testBookBaseUrl(bookInstanceId) },
    });
    const linkedBook = fakeBook({
        title: "Linked",
        fields: { bookInstanceId: linkedInstanceId, draft: true },
    });
    fakeLibrary.add({ books: [book, linkedBook] });
    await serveTestBook(context, {
        bookInstanceId,
        folder: "quiz",
        title: "Quiz",
    });
    await openReadViewByAddress(page, book.objectId as string);
    await pretendToSignIn(page, "reader@example.com");
    await askAsPlayer(page, {
        bookInstanceId: linkedInstanceId,
        bookUrl: `/book/${linkedInstanceId}/index.htm`,
    });

    await expect
        .poll(async () => (await getLogins()).pop())
        .toMatchObject({
            sessionToken: "a-token",
            bookInstanceId: linkedInstanceId,
            bookId: linkedBook.objectId,
        });
});
