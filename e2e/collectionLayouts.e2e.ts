import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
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
    getBreadcrumbs,
    getCollectionCards,
    getRowsWithMoreCard,
    openCollectionCard,
    openCollectionPage,
    openMoreCard,
} from "./helpers/collectionPage";

// What a collection's page shows of its books in the layouts other than by-language
// (CollectionLayout.tsx: by-topic, by-level, all-books, no-books), the "More" card that ends a row
// that has more books than it shows, the banner's count of the collection's books, and the row of
// cards of a collection's child collections. Every test runs on the fake library, so it declares
// the collection and its books itself.

const english = fakeLanguage("en", "English");

const kUrlKey = "layout-test";
const kLabel = "Layout Test";
const kShelfTag = `bookshelf:${kUrlKey}`;

/** A book in English on the test collection's bookshelf. */
function shelfBook(options: FakeBookOptions) {
    return fakeBook({
        languages: [english],
        ...options,
        tags: [kShelfTag, ...(options.tags ?? [])],
    });
}

/** The heading of the test collection's row of books with `topic` on a by-topic page. */
function topicRow(topic: string) {
    return `${kLabel} - ${topic}`;
}

/** Put a collection of these books, laid out as `layout`, in the library, and open its page. */
async function openCollectionOf(
    page: Page,
    fakeLibrary: FakeLibrary,
    collection: Partial<FakeCollectionOptions>,
    books: FakeBook[]
) {
    fakeLibrary.add({
        collections: [
            fakeCollection({
                urlKey: kUrlKey,
                label: kLabel,
                layout: "by-topic",
                filter: { tag: kShelfTag },
                ...collection,
            }),
        ],
        books,
    });
    await openCollectionPage(page, kUrlKey);
}

test("a by-topic collection shows a row for each topic that its books have, in the site's order of topics, and its books with no topic last", async ({
    page,
    fakeLibrary,
}) => {
    await openCollectionOf(page, fakeLibrary, { layout: "by-topic" }, [
        shelfBook({ title: "No Topic" }),
        shelfBook({ title: "Counting", tags: ["topic:Math"] }),
        shelfBook({
            title: "Sick Goat",
            tags: ["topic:Animal Stories", "topic:Health"],
        }),
        shelfBook({ title: "Wash Hands", tags: ["topic:Health"] }),
        // Not on the collection's bookshelf.
        fakeBook({
            title: "Elsewhere",
            languages: [english],
            tags: ["topic:Math"],
        }),
    ]);

    // A book with two topics is in both rows; a topic that no book has gets no row; the newest
    // book comes first in a row (the last book declared is the newest).
    await expect
        .poll(() => getBookRows(page))
        .toEqual([
            { heading: topicRow("Animal Stories"), books: ["Sick Goat"] },
            { heading: topicRow("Health"), books: ["Wash Hands", "Sick Goat"] },
            { heading: topicRow("Math"), books: ["Counting"] },
            { heading: topicRow("Other"), books: ["No Topic"] },
        ]);
});

test("a collection whose layout Contentful does not set shows its books by topic", async ({
    page,
    fakeLibrary,
}) => {
    fakeLibrary.add({
        collections: [
            {
                ...fakeCollection({
                    urlKey: kUrlKey,
                    label: kLabel,
                    layout: "by-topic",
                    filter: { tag: kShelfTag },
                }),
                // No layout at all.
                fields: {
                    urlKey: kUrlKey,
                    label: kLabel,
                    filter: { tag: kShelfTag },
                },
            },
        ],
        books: [
            shelfBook({ title: "Counting", tags: ["topic:Math"] }),
            shelfBook({ title: "No Topic" }),
        ],
    });
    await openCollectionPage(page, kUrlKey);

    await expect
        .poll(() => getBookRows(page))
        .toEqual([
            { heading: topicRow("Math"), books: ["Counting"] },
            { heading: topicRow("Other"), books: ["No Topic"] },
        ]);
});

test("a by-level collection shows a row for each level, from a level set by a person or else the computed one, and its books with no level last", async ({
    page,
    fakeLibrary,
}) => {
    await openCollectionOf(page, fakeLibrary, { layout: "by-level" }, [
        shelfBook({ title: "No Level" }),
        shelfBook({ title: "Set One", tags: ["level:1"] }),
        shelfBook({ title: "Computed Two", tags: ["computedLevel:2"] }),
        // A level that a person set wins over the computed one.
        shelfBook({
            title: "Set Three",
            tags: ["level:3", "computedLevel:1"],
        }),
        shelfBook({ title: "Set Four", tags: ["level:4"] }),
    ]);

    await expect
        .poll(() => getBookRows(page))
        .toEqual([
            { heading: "Level 1", books: ["Set One"] },
            { heading: "Level 2", books: ["Computed Two"] },
            { heading: "Level 3", books: ["Set Three"] },
            { heading: "Level 4", books: ["Set Four"] },
            { heading: "Books that don't have a level", books: ["No Level"] },
        ]);
});

// More books than a row of one line shows (BookCardGroup asks for 20).
const kMoreThanARow = 21;

test("an all-books collection shows all its books in one group, with no More card", async ({
    page,
    fakeLibrary,
}) => {
    const titles = Array.from(
        { length: kMoreThanARow },
        (_, i) => `Book ${i + 1}`
    );
    await openCollectionOf(
        page,
        fakeLibrary,
        { layout: "all-books" },
        titles.map((title, i) =>
            // Topics and levels do not split an all-books collection.
            shelfBook({ title, tags: [i % 2 ? "topic:Math" : "level:1"] })
        )
    );

    await expect
        .poll(() => getBookRows(page))
        .toEqual([{ heading: kLabel, books: [...titles].reverse() }]);
    expect(await getRowsWithMoreCard(page)).toEqual([]);
});

test("a no-books collection shows none of its books, though its banner counts them", async ({
    page,
    fakeLibrary,
}) => {
    await openCollectionOf(page, fakeLibrary, { layout: "no-books" }, [
        shelfBook({ title: "Counting", tags: ["topic:Math"] }),
        shelfBook({ title: "No Topic" }),
    ]);

    await expect.poll(() => getBookCount(page)).toBe(2);
    expect(await getBookRows(page)).toEqual([]);
});

test("a row of books that has more than it shows ends with a More card, which opens all the row's books", async ({
    page,
    fakeLibrary,
}) => {
    const mathTitles = Array.from(
        { length: kMoreThanARow },
        (_, i) => `Math ${i + 1}`
    );
    await openCollectionOf(page, fakeLibrary, { layout: "by-topic" }, [
        ...mathTitles.map((title) =>
            shelfBook({ title, tags: ["topic:Math"] })
        ),
        shelfBook({ title: "Wash Hands", tags: ["topic:Health"] }),
    ]);

    // The Math row shows the newest 20 and a More card; the Health row has all its books.
    await expect
        .poll(() => getBookRows(page))
        .toEqual([
            { heading: topicRow("Health"), books: ["Wash Hands"] },
            {
                heading: topicRow("Math"),
                books: [...mathTitles].reverse().slice(0, 20),
            },
        ]);
    expect(await getRowsWithMoreCard(page)).toEqual([topicRow("Math")]);

    // The More card opens a page of every Math book of the collection, under the collection's
    // breadcrumbs. (The test below checks the last breadcrumb, the topic's.)
    await openMoreCard(page, topicRow("Math"));
    await expect
        .poll(async () => (await getAllBookTitles(page)).sort())
        .toEqual([...mathTitles].sort());
    await expect.poll(() => getBookCount(page)).toBe(kMoreThanARow);
    expect(
        (await getBreadcrumbs(page)).slice(0, 2).map((c) => c.label)
    ).toEqual(["Home", kLabel]);
});

// BL-17630: Breadcrumbs.tsx names a level's, a search's and a language's part of a collection, but
// not a topic's, whose breadcrumb reads "topic:Math".
test.fixme(
    "the page of a collection's books with one topic names the topic in its last breadcrumb",
    async ({ page, fakeLibrary }) => {
        await openCollectionOf(page, fakeLibrary, { layout: "by-topic" }, [
            shelfBook({ title: "Counting", tags: ["topic:Math"] }),
        ]);
        await openCollectionPage(page, `${kUrlKey}/:topic:Math`);

        expect((await getBreadcrumbs(page)).map((c) => c.label)).toEqual([
            "Home",
            kLabel,
            "Math",
        ]);
    }
);

test("a collection's banner counts each of its books once, and the collection lists none that is a draft or out of circulation", async ({
    page,
    fakeLibrary,
}) => {
    await openCollectionOf(page, fakeLibrary, { layout: "by-topic" }, [
        shelfBook({ title: "Counting", tags: ["topic:Math"] }),
        // In two rows, counted once.
        shelfBook({
            title: "Sick Goat",
            tags: ["topic:Math", "topic:Health"],
        }),
        shelfBook({
            title: "Draft",
            tags: ["topic:Math"],
            fields: { draft: true },
        }),
        shelfBook({
            title: "Out Of Circulation",
            tags: ["topic:Math"],
            fields: { inCirculation: false },
        }),
        // Not on the collection's bookshelf.
        fakeBook({
            title: "Elsewhere",
            languages: [english],
            tags: ["topic:Math"],
        }),
    ]);

    await expect.poll(() => getBookCount(page)).toBe(2);
    await expect
        .poll(() => getBookRows(page))
        .toEqual([
            { heading: topicRow("Health"), books: ["Sick Goat"] },
            { heading: topicRow("Math"), books: ["Sick Goat", "Counting"] },
        ]);
});

// Whether a collection shows the rebranded duplicates of books is the collection's choice: its
// filter's `rebrand` ("No" leaves them out; left out, the collection has them).
for (const { rebrand, shown } of [
    { rebrand: undefined, shown: true },
    { rebrand: "No", shown: false },
])
    test(`a collection whose filter has ${
        rebrand ? `rebrand "${rebrand}"` : "no rebrand"
    } ${
        shown ? "counts and lists" : "neither counts nor lists"
    } its rebranded duplicates`, async ({ page, fakeLibrary }) => {
        await openCollectionOf(
            page,
            fakeLibrary,
            {
                layout: "by-topic",
                filter: { tag: kShelfTag, ...(rebrand ? { rebrand } : {}) },
            },
            [
                shelfBook({ title: "Counting", tags: ["topic:Math"] }),
                shelfBook({
                    title: "Rebranded",
                    tags: ["topic:Math"],
                    fields: { rebrand: true },
                }),
            ]
        );

        await expect.poll(() => getBookCount(page)).toBe(shown ? 2 : 1);
        await expect
            .poll(() => getBookRows(page))
            .toEqual([
                {
                    heading: topicRow("Math"),
                    books: shown ? ["Rebranded", "Counting"] : ["Counting"],
                },
            ]);
    });

test("a collection's child collections show as a row of cards in Contentful's order, and a card opens its collection under the parent's breadcrumbs", async ({
    page,
    fakeLibrary,
}) => {
    // Each child is a bookshelf of its own; Contentful lists them out of alphabetical order.
    const child = (urlKey: string, label: string) =>
        fakeCollection({
            urlKey,
            label,
            layout: "by-topic",
            filter: { tag: `bookshelf:${urlKey}` },
        });
    const zebras = child("zebra-books", "Zebras");
    const apples = child("apple-books", "Apples");
    const mangoes = child("mango-books", "Mangoes");
    // The row that holds the cards: a collection whose children are collections, laid out as cards.
    const row = fakeCollection({
        urlKey: "fruit-and-animals",
        label: "Fruit and Animals",
        layout: "row-of-cards-with-just-labels-and-book-count",
        childCollections: [zebras, apples, mangoes],
    });
    const book = (title: string, urlKey: string) =>
        fakeBook({
            title,
            languages: [english],
            tags: [`bookshelf:${urlKey}`, "topic:Math"],
        });
    fakeLibrary.add({
        collections: [
            fakeCollection({
                urlKey: kUrlKey,
                label: kLabel,
                layout: "no-books",
                childCollections: [row],
            }),
            row,
            zebras,
            apples,
            mangoes,
        ],
        books: [
            book("Striped", "zebra-books"),
            book("Red", "apple-books"),
            book("Green", "apple-books"),
            book("Ripe", "mango-books"),
        ],
    });
    await openCollectionPage(page, kUrlKey);

    await expect
        .poll(() => getCollectionCards(page))
        .toEqual([
            { label: "Zebras", bookCount: 1 },
            { label: "Apples", bookCount: 2 },
            { label: "Mangoes", bookCount: 1 },
        ]);

    await openCollectionCard(page, "Apples");
    await expect
        .poll(async () => (await getAllBookTitles(page)).sort())
        .toEqual(["Green", "Red"]);
    expect((await getBreadcrumbs(page)).map((c) => c.label)).toEqual([
        "Home",
        kLabel,
        "Apples",
    ]);
});
