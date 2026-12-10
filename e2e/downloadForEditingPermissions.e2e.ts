import { expect, test } from "./fixtures";
import {
    kCollectionEditorBookshelf,
    signInAs,
    TestAccount,
} from "./helpers/account";
import { letSiteAskBloomApiAboutPermissions } from "./helpers/bloomApi";

// Test case 108, "Download for Editing Permissions":
// https://app.notion.com/p/Download-for-Editing-Permissions-3f24bb19df1281cfbab2da6b60485d7f
//
// Which signed-in users see a book page's "Download into Bloom for editing" button: a regular user
// sees it only on their own books (My Books); a collection editor on the books of their collection
// and on their own; a moderator on every book.
//
// The case presumes a collection editor of the "Pratham" bookshelf. On dev the collection editor
// account edits the e2e-test-bookshelf collection instead (helpers/account.ts), and a book is in
// that collection when it carries the tag `bookshelf:e2e-test-bookshelf`.
//
// The site shows the button when the Bloom API says that the user may reupload the book. The API
// refuses to answer the suite's dev.localhost site, so each test lets the page's question through
// (helpers/bloomApi.ts); the answer is still the API's own decision about that user and book.

const kDownloadForEditing = "Download into Bloom for editing";

type BookOnDev =
    | "the tester's own book"
    | "the tester's book on the collection editor's bookshelf"
    | "the collection editor's own book"
    | "a book that none of the test accounts uploaded";

const kWhoSeesTheButton: {
    account: TestAccount;
    role: string;
    sees: Record<BookOnDev, boolean>;
}[] = [
    {
        account: "tester",
        role: "a regular user",
        sees: {
            "the tester's own book": true,
            "the tester's book on the collection editor's bookshelf": true,
            "the collection editor's own book": false,
            "a book that none of the test accounts uploaded": false,
        },
    },
    {
        account: "collectionEditor",
        role: "a collection editor",
        sees: {
            "the tester's own book": false,
            "the tester's book on the collection editor's bookshelf": true,
            "the collection editor's own book": true,
            "a book that none of the test accounts uploaded": false,
        },
    },
    {
        account: "moderator",
        role: "a moderator",
        sees: {
            "the tester's own book": true,
            "the tester's book on the collection editor's bookshelf": true,
            "the collection editor's own book": true,
            "a book that none of the test accounts uploaded": true,
        },
    },
];

for (const { account, role, sees } of kWhoSeesTheButton) {
    test(`[Test Case ID 108] ${role} sees "${kDownloadForEditing}" only where they may edit the book`, async ({
        page,
        context,
        devBooks,
    }) => {
        await letSiteAskBloomApiAboutPermissions(context);

        const othersBook = await devBooks.findHarvestedBookWithPdf();
        const books: Record<BookOnDev, string> = {
            "the tester's own book": (
                await devBooks.make({ filesFrom: othersBook })
            ).id,
            "the tester's book on the collection editor's bookshelf": (
                await devBooks.make({
                    filesFrom: othersBook,
                    tags: [`bookshelf:${kCollectionEditorBookshelf}`],
                })
            ).id,
            "the collection editor's own book": (
                await devBooks.make(
                    { filesFrom: othersBook },
                    "collectionEditor"
                )
            ).id,
            "a book that none of the test accounts uploaded": othersBook.id,
        };

        await page.goto("/");
        await signInAs(page, account);

        for (const [book, bookId] of Object.entries(books) as [
            BookOnDev,
            string
        ][]) {
            const shouldSee = sees[book];
            // The button waits for the API's answer about the user's permissions on the book, so
            // the test waits for that answer before it looks.
            const permissionsAnswer = page.waitForResponse(
                (response) =>
                    response.url().includes(`/books/${bookId}:permissions`) &&
                    response.request().method() === "GET",
                { timeout: 30_000 }
            );
            await page.goto(`/book/${bookId}`);
            const answer = await permissionsAnswer;
            expect(
                answer.ok(),
                `The Bloom API should answer the question about ${book}'s permissions`
            ).toBe(true);
            expect(
                (await answer.json()).reupload === true,
                `The Bloom API should ${
                    shouldSee ? "let" : "not let"
                } ${role} reupload ${book}`
            ).toBe(shouldSee);
            // The page has loaded the book once its title shows.
            await expect(page.locator("h1").first()).toBeVisible({
                timeout: 30_000,
            });

            const button = page.getByRole("button", {
                name: kDownloadForEditing,
            });
            if (shouldSee)
                await expect(
                    button,
                    `${role} should see "${kDownloadForEditing}" on ${book}`
                ).toBeVisible({ timeout: 30_000 });
            else {
                // Until the site has applied the answer, it shows no button either way. The page
                // gets the answer when the response ends, and React draws what it leads to by
                // the second animation frame after that.
                await page.evaluate(
                    () =>
                        new Promise<void>((resolve) =>
                            requestAnimationFrame(() =>
                                requestAnimationFrame(() =>
                                    setTimeout(resolve, 0)
                                )
                            )
                        )
                );
                await expect(
                    button,
                    `${role} should not see "${kDownloadForEditing}" on ${book}`
                ).toHaveCount(0);
            }
        }
    });
}
