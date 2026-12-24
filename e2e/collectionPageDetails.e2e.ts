import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { BookOrderingScheme } from "../src/model/ContentInterfaces";
import {
    fakeBanner,
    fakeBook,
    fakeCollection,
    fakeLanguage,
    FakeBook,
    FakeBookOptions,
    FakeCollectionOptions,
} from "./fakeLibrary/data";
import type { FakeLibrary } from "./fakeLibrary/fakeLibrary";
import {
    getAllBookTitles,
    getBookCount,
    getBookRows,
    getCollectionCards,
    getCollectionDownloadButtons,
    getScrollTop,
    openCollectionPage,
    openCollectionCard,
    pressCollectionDownloadButton,
    scrollPageDownBy,
} from "./helpers/collectionPage";
import {
    getBanner,
    getBannerPictureCredits,
    getBannerPictures,
} from "./helpers/homePage";

// The parts of a collection's page (CollectionPage.tsx) that collectionLayouts.e2e.ts leaves out:
// its banner from Contentful, the order of its books, a collection whose filter is only on its
// child collections, the buttons that download a set of its books or get its app, and that a
// collection opened while the page is scrolled down shows from its top. Every test runs on the fake
// library, so it declares the collection and its books itself.

const english = fakeLanguage("en", "English");

const kUrlKey = "details-test";
const kLabel = "Details Test";
const kShelfTag = `bookshelf:${kUrlKey}`;

/** A book in English on the test collection's bookshelf. */
function shelfBook(options: FakeBookOptions) {
    return fakeBook({
        languages: [english],
        ...options,
        tags: [kShelfTag, ...(options.tags ?? [])],
    });
}

/** Put the test collection, with these settings and books, in the library, and open its page. */
async function openCollectionOf(
    page: Page,
    fakeLibrary: FakeLibrary,
    collection: Partial<FakeCollectionOptions>,
    books: FakeBook[] = [],
    more: Parameters<FakeLibrary["add"]>[0] = {}
) {
    fakeLibrary.add({
        ...more,
        collections: [
            fakeCollection({
                urlKey: kUrlKey,
                label: kLabel,
                layout: "all-books",
                filter: { tag: kShelfTag },
                ...collection,
            }),
            ...(more.collections ?? []),
        ],
        books: [...books, ...(more.books ?? [])],
    });
    await openCollectionPage(page, kUrlKey);
}

test.describe("a collection's banner", () => {
    test("shows the title, description, background picture with its credits, and logo of the collection's banner in Contentful", async ({
        page,
        fakeLibrary,
    }) => {
        const banner = fakeBanner({
            title: "Stories from the River",
            description: "Books **written** by people who live by the river.",
            backgroundImage: {
                fileName: "river.jpg",
                altText: "A river at dawn",
                credits: "Photo by Ana Lopez",
            },
            logo: { fileName: "river-logo.png", altText: "River project" },
        });
        await openCollectionOf(page, fakeLibrary, { banner }, [], {
            collections: [banner],
        });

        expect(await getBanner(page)).toEqual({
            title: "Stories from the River",
            description: "Books written by people who live by the river.",
        });
        expect(await getBannerPictures(page)).toEqual({
            background: "river.jpg",
            logo: { fileName: "river-logo.png", altText: "River project" },
        });
        expect(await getBannerPictureCredits(page)).toBe("Photo by Ana Lopez");
    });

    test("without pictures shows no background, no logo and no credits", async ({
        page,
        fakeLibrary,
    }) => {
        const banner = fakeBanner({
            title: "Plain Banner",
            description: "Nothing but words.",
        });
        await openCollectionOf(page, fakeLibrary, { banner }, [], {
            collections: [banner],
        });

        expect(await getBanner(page)).toEqual({
            title: "Plain Banner",
            description: "Nothing but words.",
        });
        expect(await getBannerPictures(page)).toEqual({
            background: undefined,
            logo: undefined,
        });
        expect(await getBannerPictureCredits(page)).toBeUndefined();
    });

    test("with a background picture that has no credits offers no credits", async ({
        page,
        fakeLibrary,
    }) => {
        const banner = fakeBanner({
            title: "Uncredited",
            backgroundImage: { fileName: "field.jpg", altText: "A field" },
        });
        await openCollectionOf(page, fakeLibrary, { banner }, [], {
            collections: [banner],
        });

        expect((await getBannerPictures(page)).background).toBe("field.jpg");
        expect(await getBannerPictureCredits(page)).toBeUndefined();
    });

    test("of a collection that names no banner in Contentful shows the collection's name", async ({
        page,
        fakeLibrary,
    }) => {
        await openCollectionOf(page, fakeLibrary, {});

        expect((await getBanner(page)).title).toBe(kLabel);
    });
});

// The order of the collection's books for each of its sort settings (Contentful's bookSortOrder).
// The books are created in this order: "Apple", then "3 Cherries", then "10 Bananas"; they were
// last uploaded in another: "10 Bananas", then "Apple", then "3 Cherries".
const kSortCases: {
    bookSortOrder?: BookOrderingScheme;
    what: string;
    titles: string[];
}[] = [
    {
        bookSortOrder: undefined,
        what: "newest first, when the collection sets no order",
        titles: ["10 Bananas", "3 Cherries", "Apple"],
    },
    {
        bookSortOrder: BookOrderingScheme.NewestCreationsFirst,
        what: "newest first",
        titles: ["10 Bananas", "3 Cherries", "Apple"],
    },
    {
        bookSortOrder: BookOrderingScheme.LastUploadedFirst,
        what: "last uploaded first",
        titles: ["3 Cherries", "Apple", "10 Bananas"],
    },
    {
        bookSortOrder: BookOrderingScheme.TitleAlphabetical,
        what: "by title, numbers by their value",
        titles: ["3 Cherries", "10 Bananas", "Apple"],
    },
    {
        bookSortOrder: BookOrderingScheme.TitleAlphaIgnoringNumbers,
        what: "by title, after any number it starts with",
        titles: ["Apple", "10 Bananas", "3 Cherries"],
    },
];

/** A shelf book with this title, in the topic Math, last uploaded at `lastUploaded`. */
function sortBook(title: string, lastUploaded: string) {
    return shelfBook({
        title,
        tags: ["topic:Math"],
        fields: { lastUploaded: { __type: "Date", iso: lastUploaded } },
    });
}

for (const layout of ["all-books", "by-topic"] as const)
    for (const sortCase of kSortCases)
        test(`a ${layout} collection sorts its books ${sortCase.what}`, async ({
            page,
            fakeLibrary,
        }) => {
            await openCollectionOf(
                page,
                fakeLibrary,
                { layout, bookSortOrder: sortCase.bookSortOrder },
                [
                    sortBook("Apple", "2025-06-02T00:00:00.000Z"),
                    sortBook("3 Cherries", "2025-06-03T00:00:00.000Z"),
                    sortBook("10 Bananas", "2025-06-01T00:00:00.000Z"),
                ]
            );

            await expect
                .poll(() => getAllBookTitles(page))
                .toEqual(sortCase.titles);
        });

test.describe("a collection with no filter of its own", () => {
    test("counts in its banner the books of its child collections and of theirs, each once, and shows only its children's books and cards", async ({
        page,
        fakeLibrary,
    }) => {
        const grandchild = fakeCollection({
            urlKey: "details-grandchild",
            label: "Grandchild",
            layout: "all-books",
            filter: { tag: "bookshelf:details-c" },
        });
        const childA = fakeCollection({
            urlKey: "details-child-a",
            label: "Child A",
            layout: "all-books",
            filter: { tag: "bookshelf:details-a" },
        });
        const childB = fakeCollection({
            urlKey: "details-child-b",
            label: "Child B",
            // A collection with child collections shows as a row of their cards.
            layout: "row-of-icon-cards",
            filter: { tag: "bookshelf:details-b" },
            childCollections: [grandchild],
        });
        await openCollectionOf(
            page,
            fakeLibrary,
            {
                layout: "by-topic",
                filter: undefined,
                childCollections: [childA, childB],
            },
            [
                fakeBook({ title: "A1", tags: ["bookshelf:details-a"] }),
                fakeBook({ title: "A2", tags: ["bookshelf:details-a"] }),
                fakeBook({ title: "B1", tags: ["bookshelf:details-b"] }),
                fakeBook({
                    title: "In A and B",
                    tags: ["bookshelf:details-a", "bookshelf:details-b"],
                }),
                fakeBook({ title: "C1", tags: ["bookshelf:details-c"] }),
                fakeBook({ title: "Elsewhere", tags: ["bookshelf:other"] }),
                fakeBook({ title: "No Shelf" }),
            ],
            { collections: [childA, childB, grandchild] }
        );

        await expect.poll(() => getBookCount(page)).toBe(5);
        // Child A, which has no child collections, shows a row of its books; Child B shows a card
        // for its own child. No book that none of them has is shown.
        await expect
            .poll(async () => [...new Set(await getAllBookTitles(page))])
            .toEqual(["In A and B", "A2", "A1"]);
        expect(await getCollectionCards(page)).toEqual([
            { label: "Grandchild", bookCount: 1 },
        ]);
    });

    test("whose child collections have none either counts and lists no books", async ({
        page,
        fakeLibrary,
    }) => {
        const child = fakeCollection({
            urlKey: "details-child-no-filter",
            label: "Child Without Filter",
            layout: "no-books",
        });
        await openCollectionOf(
            page,
            fakeLibrary,
            {
                layout: "by-topic",
                filter: undefined,
                childCollections: [child],
            },
            [fakeBook({ title: "Anywhere", tags: ["bookshelf:other"] })],
            { collections: [child] }
        );

        await expect.poll(() => getBookRows(page)).toEqual([]);
        expect(await getBookCount(page)).toBeUndefined();
    });
});

test.describe("a collection's download buttons", () => {
    const kBloomPubBundle = "https://example.org/sets/river.bloombundle";
    const kSourceBundle = "https://example.org/sets/river.bloompack";
    const kAlphaTilesApp =
        "https://play.google.com/store/apps/details?id=org.alphatilesapps.river";

    test("offer the collection's BloomPUB bundle, Bloom source bundle and Alpha Tiles app, and each downloads its file or opens its app's page", async ({
        page,
        fakeLibrary,
    }) => {
        await openCollectionOf(page, fakeLibrary, {
            fields: {
                urlForBloomPubBundle: kBloomPubBundle,
                urlForBloomSourceBundle: kSourceBundle,
                urlForAlphaTiles: kAlphaTilesApp,
            },
        });

        // The Alpha Tiles link asks Bloom Reader to hand it to the phone, which opens the Play Store.
        const alphaTilesLink = `${kAlphaTilesApp}&external=true`;
        expect(await getCollectionDownloadButtons(page)).toEqual([
            {
                label: "Download this set of books to Bloom Reader",
                href: kBloomPubBundle,
            },
            {
                label:
                    "Download this set of shellbooks for translating in Bloom Editor",
                href: kSourceBundle,
            },
            {
                label: `${kLabel} Literacy Game App Alpha Tiles`,
                href: alphaTilesLink,
            },
        ]);
        expect(
            await pressCollectionDownloadButton(
                page,
                "Download this set of books"
            )
        ).toBe(kBloomPubBundle);
        expect(
            await pressCollectionDownloadButton(
                page,
                "Download this set of shellbooks"
            )
        ).toBe(kSourceBundle);
        expect(
            await pressCollectionDownloadButton(
                page,
                `${kLabel} Literacy Game App`
            )
        ).toBe(alphaTilesLink);
    });

    test("leave an Alpha Tiles link that already asks to be handed to the phone as it is", async ({
        page,
        fakeLibrary,
    }) => {
        const link = `${kAlphaTilesApp}&external=true&hl=fr`;
        await openCollectionOf(page, fakeLibrary, {
            fields: { urlForAlphaTiles: link },
        });

        expect(await getCollectionDownloadButtons(page)).toEqual([
            { label: `${kLabel} Literacy Game App Alpha Tiles`, href: link },
        ]);
    });

    test("are not offered by a collection that has no bundle and no app", async ({
        page,
        fakeLibrary,
    }) => {
        await openCollectionOf(page, fakeLibrary, {}, [
            shelfBook({ title: "Just a Book" }),
        ]);

        await expect
            .poll(() => getAllBookTitles(page))
            .toEqual(["Just a Book"]);
        expect(await getCollectionDownloadButtons(page)).toEqual([]);
    });
});

test("a collection opened while the page is scrolled down shows from its top", async ({
    page,
    fakeLibrary,
}) => {
    // The test collection's page shows a card for the collection "Stories", then rows of its own
    // books, enough to scroll. Stories has enough books that its page is tall too, so the browser
    // would keep a position that the site did not reset.
    const storiesShelf = "bookshelf:details-stories";
    const stories = fakeCollection({
        urlKey: "details-stories",
        label: "Stories",
        layout: "all-books",
        filter: { tag: storiesShelf },
    });
    const sets = fakeCollection({
        urlKey: "details-sets",
        label: "Sets",
        layout: "row-of-icon-cards",
        childCollections: [stories],
    });
    const topics = ["Agriculture", "Animal Stories", "Culture", "Health"];
    await openCollectionOf(
        page,
        fakeLibrary,
        { layout: "by-topic", childCollections: [sets] },
        topics.map((topic) =>
            shelfBook({ title: topic, tags: [`topic:${topic}`] })
        ),
        {
            collections: [sets, stories],
            books: Array.from({ length: 30 }, (_, i) =>
                fakeBook({ title: `Story ${i + 1}`, tags: [storiesShelf] })
            ),
        }
    );

    expect(await scrollPageDownBy(page, 300)).toBe(300);
    await openCollectionCard(page, "Stories");

    expect(await getScrollTop(page)).toBe(0);
    await expect.poll(() => getAllBookTitles(page)).toHaveLength(30);
});
