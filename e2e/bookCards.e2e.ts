import { expect, test } from "./fixtures";
import {
    fakeBook,
    fakeCollection,
    fakeLanguage,
    FakeBookOptions,
} from "./fakeLibrary/data";
import type { FakeLibrary } from "./fakeLibrary/fakeLibrary";
import {
    getBookCards,
    getBreadcrumbs,
    openBookCard,
    openCollectionPage,
} from "./helpers/collectionPage";
import { getBookPageTitle } from "./helpers/book";
import { getPagePath } from "./helpers/searchPage";

// What a book card (BookCard.tsx) shows of its book: its thumbnail, its title in the language of
// the page (getBestBookTitle in Book.ts), cut short when it is too long for the card
// (SmartTruncateMarkup.tsx), and its languages, each with an icon for each feature that the book
// has in that language (LanguageFeatureList.tsx); and where clicking it goes. Every test runs on the
// fake library, so it declares the collection and its books itself.

const english = fakeLanguage("en", "English");
const french = fakeLanguage("fr", "français", { englishName: "French" });

const kShelfUrlKey = "card-test-shelf";
const kShelfLabel = "Card Test Shelf";

// The tooltips of the feature icons, as the site names the features (FeatureHelper.tsx).
const kTalkingBookIcon = "Talking Book";
const kVisuallyImpairedIcon = "Features for the Visually Impaired";

/** A book on the test shelf. */
function shelfBook(options: FakeBookOptions) {
    return fakeBook({
        languages: [english],
        ...options,
        tags: [`bookshelf:${kShelfUrlKey}`, "topic:Story Book"],
    });
}

/** Put the test shelf (all its books in one group), the template of a language's page, and these
 * books in the library. */
function declareLibrary(
    fakeLibrary: FakeLibrary,
    books: ReturnType<typeof fakeBook>[]
) {
    fakeLibrary.add({
        collections: [
            fakeCollection({
                urlKey: kShelfUrlKey,
                label: kShelfLabel,
                layout: "all-books",
                filter: { tag: `bookshelf:${kShelfUrlKey}` },
            }),
            fakeCollection({
                urlKey: "[Template Language Collection]",
                label: "$1",
                layout: "all-books",
            }),
        ],
        books,
    });
}

test('a book card shows the book\'s own thumbnail and its title, and a title too long for the card is cut short with "..."', async ({
    page,
    fakeLibrary,
}) => {
    const short = shelfBook({ title: "The Hen" });
    const kLongTitle =
        "The Very Long Story of the Little Red Hen Who Baked the Bread That Nobody Would Help Her Bake";
    const long = shelfBook({ title: kLongTitle });
    declareLibrary(fakeLibrary, [short, long]);
    await openCollectionPage(page, kShelfUrlKey);

    await expect.poll(async () => (await getBookCards(page)).length).toBe(2);
    const cards = await getBookCards(page);
    const cardOf = (bookId: string) =>
        cards.find((card) => card.bookId === bookId)!;

    for (const book of [short, long]) {
        // The harvester's thumbnail, in the book's own folder.
        expect(cardOf(book.objectId).thumbnail).toContain(
            `${book.objectId}/thumbnails/thumbnail-256.png`
        );
        await expect
            .poll(
                async () =>
                    (await getBookCards(page)).find(
                        (card) => card.bookId === book.objectId
                    )?.thumbnailLoaded
            )
            .toBe(true);
    }
    expect(cardOf(short.objectId).title).toBe("The Hen");

    // The long title ends in "..." where the card cut it, after a start of the real title.
    await expect
        .poll(
            async () =>
                (await getBookCards(page)).find(
                    (card) => card.bookId === long.objectId
                )?.title
        )
        .toMatch(/\.\.\.$/);
    const cut = (await getBookCards(page)).find(
        (card) => card.bookId === long.objectId
    )!.title;
    const shownStart = cut.replace(/\.\.\.$/, "").trim();
    expect(shownStart.length).toBeGreaterThan(5);
    expect(kLongTitle.startsWith(shownStart)).toBe(true);
    expect(shownStart.length).toBeLessThan(kLongTitle.length);
});

test("on a language's page a book card shows the book's title in that language, and elsewhere its title", async ({
    page,
    fakeLibrary,
}) => {
    const hen = shelfBook({
        languages: [english, french],
        titles: { en: "The Red Hen", fr: "La Poule Rousse" },
    });
    declareLibrary(fakeLibrary, [hen]);

    const titleShown = async () =>
        (await getBookCards(page)).find((card) => card.bookId === hen.objectId)
            ?.title;

    await openCollectionPage(page, "language:fr");
    await expect.poll(titleShown).toBe("La Poule Rousse");

    await openCollectionPage(page, "language:en");
    await expect.poll(titleShown).toBe("The Red Hen");

    // A collection that is about no language shows the book's title in its first language.
    await openCollectionPage(page, kShelfUrlKey);
    await expect.poll(titleShown).toBe("The Red Hen");
});

test("a book card lists the book's languages, its first language first (the page's language before it on a language's page), each with an icon for each feature that the book has in that language", async ({
    page,
    fakeLibrary,
}) => {
    // French is the book's first language (the language of its PDF), though Bloom lists English
    // first. The book is a talking book in French only, and has visually impaired features in
    // both. "motion" belongs to no language, and "talkingBook" alone names none.
    const hen = shelfBook({
        title: "La Poule Rousse",
        languages: [english, french],
        lang1Tag: "fr",
        features: [
            "talkingBook",
            "talkingBook:fr",
            "blind",
            "blind:en",
            "blind:fr",
            "motion",
        ],
    });
    const plain = shelfBook({ title: "The Dog" });
    declareLibrary(fakeLibrary, [hen, plain]);

    const languagesShown = async (bookId: string) =>
        (await getBookCards(page)).find((card) => card.bookId === bookId)
            ?.languages;

    await openCollectionPage(page, kShelfUrlKey);
    await expect
        .poll(() => languagesShown(hen.objectId))
        .toEqual([
            {
                name: "French (français)",
                featureIcons: [kTalkingBookIcon, kVisuallyImpairedIcon],
            },
            { name: "English", featureIcons: [kVisuallyImpairedIcon] },
        ]);
    expect(await languagesShown(plain.objectId)).toEqual([
        { name: "English", featureIcons: [] },
    ]);

    await openCollectionPage(page, "language:en");
    await expect
        .poll(() => languagesShown(hen.objectId))
        .toEqual([
            { name: "English", featureIcons: [kVisuallyImpairedIcon] },
            {
                name: "French (français)",
                featureIcons: [kTalkingBookIcon, kVisuallyImpairedIcon],
            },
        ]);
});

test("clicking a book card opens the book's page under the breadcrumbs of the collection that it was in", async ({
    page,
    fakeLibrary,
}) => {
    const hen = shelfBook({
        languages: [english, french],
        titles: { en: "The Red Hen", fr: "La Poule Rousse" },
    });
    declareLibrary(fakeLibrary, [hen]);

    await openCollectionPage(page, kShelfUrlKey);
    await openBookCard(page, hen.objectId);
    expect(await getPagePath(page)).toBe(
        `/${kShelfUrlKey}/book/${hen.objectId}`
    );
    expect(await getBookPageTitle(page)).toBe("The Red Hen");
    await expect
        .poll(async () => (await getBreadcrumbs(page)).map((c) => c.label))
        .toEqual(["Home", kShelfLabel]);

    // From a language's page, the book's page is under that language and shows its title there.
    await openCollectionPage(page, "language:fr");
    await openBookCard(page, hen.objectId);
    expect(await getPagePath(page)).toBe(`/language:fr/book/${hen.objectId}`);
    expect(await getBookPageTitle(page)).toBe("La Poule Rousse");
    await expect
        .poll(async () => (await getBreadcrumbs(page)).map((c) => c.label))
        .toEqual(["Home", "French (français) books"]);
});
