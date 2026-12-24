import { expect, test } from "./fixtures";
import { openMyBooks, signInAs, testAccountEmail } from "./helpers/account";
import { getAllBookIds } from "./helpers/collectionPage";
import { readDevBooks } from "./helpers/devBooks";

// My Books lists the signed-in person's own books, drafts included, and nobody else's: on
// dev.bloomlibrary.org, with books that the test makes for the ordinary test account and for the
// moderator account.

test("My Books lists the user's own books, a draft included, and not another person's", async ({
    page,
    devBooks,
}) => {
    const harvested = await devBooks.findHarvestedBookWithPdf();
    const myBook = await devBooks.make({ filesFrom: harvested });
    const myDraft = await devBooks.make({ filesFrom: harvested, draft: true });
    const othersBook = await devBooks.make(
        { filesFrom: harvested },
        "moderator"
    );

    await page.goto("/");
    await signInAs(page, "tester");
    await openMyBooks(page);

    await expect
        .poll(() => getAllBookIds(page), { timeout: 30_000 })
        .toEqual(expect.arrayContaining([myBook.id, myDraft.id]));
    const listed = await getAllBookIds(page);
    expect(listed).not.toContain(othersBook.id);
    const notMine = (await readDevBooks(listed)).filter(
        (book) => book.uploader?.username !== testAccountEmail("tester")
    );
    expect(
        notMine.map((book) => `${book.objectId} by ${book.uploader?.username}`),
        "My Books should list only books that the signed-in user uploaded"
    ).toEqual([]);
});
