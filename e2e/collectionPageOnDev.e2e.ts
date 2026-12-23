import { randomUUID } from "node:crypto";
import { expect, test } from "./fixtures";
import {
    getAllBookIds,
    getBookCount,
    getBooksAndLanguagesCount,
    openCollectionPage,
} from "./helpers/collectionPage";

// What dev.bloomlibrary.org's own server works out for a collection's page: which of its books the
// banner counts and the page lists. collectionLayouts.e2e.ts checks what the page does with the
// books on the fake library; this test checks that the real server's answers leave out drafts and
// books out of circulation, as the fake's do.

test("a collection's banner count and its list leave out its drafts and its books out of circulation", async ({
    page,
    devBooks,
}) => {
    // A topic that no other book on dev has, so that its page (`/topic:<name>`, a collection that
    // the site makes for any topic) holds only the books that this test makes.
    const topic = `e2e-collection-${randomUUID()}`;
    // Each book borrows a harvested book's files and the fields that describe them (its
    // languages among them), as a book that Bloom uploaded has.
    const filesFrom = await devBooks.findHarvestedBookWithPdf();
    const make = (state: { draft?: boolean; inCirculation?: boolean }) =>
        devBooks.make({ filesFrom, tags: [`topic:${topic}`], ...state });
    const listed = await make({});
    await make({ draft: true });
    await make({ inCirculation: false });

    // The topic's page lays its books out by language, and counts the books that it lists.
    await openCollectionPage(page, `topic:${topic}`);
    await expect.poll(() => getAllBookIds(page)).toEqual([listed.id]);
    // (The made book has the languages of the book whose files it borrowed, one or more.)
    await expect
        .poll(async () => (await getBooksAndLanguagesCount(page))?.books)
        .toBe(1);

    // The page of all its books (where an "All" card leads) counts them with a query of its own.
    await openCollectionPage(page, `topic:${topic}/:all:true`);
    await expect.poll(() => getBookCount(page)).toBe(1);
    await expect.poll(() => getAllBookIds(page)).toEqual([listed.id]);
});
