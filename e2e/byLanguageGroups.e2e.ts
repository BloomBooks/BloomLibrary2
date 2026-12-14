import type { Page } from "@playwright/test";
import { BookOrderingScheme } from "../src/model/ContentInterfaces";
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
    getBookRows,
    getBooksAndLanguagesCount,
    getCollectionCards,
    openCollectionCard,
    openCollectionPage,
} from "./helpers/collectionPage";

// What a collection whose layout is "by-language" or one of the "by-language-cards" layouts shows
// (ByLanguageGroups.tsx and ByLanguageCards.tsx): a row, or a card, for each language that the
// collection's books are in. Every test runs on the fake library, so it declares the collection
// and its books itself.

// The languages. Sorted by the names that the site shows, they come in another order than by their
// tags (en before de) and than by how many books the library has in each (usageCount, the order
// in which the site gets the list of languages), so a test can tell which one the page sorts by.
const english = fakeLanguage("en", "English", { usageCount: 100 });
const german = fakeLanguage("de", "Deutsch", {
    englishName: "German",
    usageCount: 900,
});
const french = fakeLanguage("fr", "français", {
    englishName: "French",
    usageCount: 300,
});
const swahili = fakeLanguage("sw", "Kiswahili", {
    englishName: "Swahili",
    usageCount: 700,
});
const tokPisin = fakeLanguage("tpi", "Tok Pisin", { usageCount: 500 });

// The names that the rows and cards show for them.
const kEnglish = "English";
const kGerman = "German (Deutsch)";
const kFrench = "French (français)";
const kSwahili = "Swahili (Kiswahili)";
const kTokPisin = "Tok Pisin";
const kPictureBook = "Picture Book (no text)";

const kUrlKey = "by-language-test";
const kShelfTag = `bookshelf:${kUrlKey}`;

/** A book on the test collection's bookshelf. */
function shelfBook(options: FakeBookOptions) {
    return fakeBook({
        ...options,
        tags: [kShelfTag, ...(options.tags ?? [])],
    });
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
                label: "By Language Test",
                layout: "by-language",
                filter: { tag: kShelfTag },
                ...collection,
            }),
        ],
        books,
    });
    await openCollectionPage(page, kUrlKey);
}

test("a by-language collection has a row for each language, sorted by the language's name, and a bilingual book is in both of its rows", async ({
    page,
    fakeLibrary,
}) => {
    await openCollectionOf(page, fakeLibrary, {}, [
        shelfBook({ title: "Kanga", languages: [tokPisin] }),
        shelfBook({ title: "Cat", languages: [english] }),
        shelfBook({
            titles: { de: "Hund", en: "Dog" },
            languages: [german, english],
        }),
        shelfBook({ title: "Ndege", languages: [swahili] }),
    ]);

    // Each row names its language and shows its books' titles in that language. The newest book
    // comes first, as nothing else is set (the last book declared is the newest).
    await expect
        .poll(() => getBookRows(page))
        .toEqual([
            { heading: kEnglish, books: ["Dog", "Cat"] },
            { heading: kGerman, books: ["Hund"] },
            { heading: kSwahili, books: ["Ndege"] },
            { heading: kTokPisin, books: ["Kanga"] },
        ]);
});

test("a by-language collection puts its picture books (no text) in a row of their own, after every language", async ({
    page,
    fakeLibrary,
}) => {
    await openCollectionOf(page, fakeLibrary, {}, [
        shelfBook({ title: "Only Pictures", languages: [] }),
        shelfBook({ title: "Kanga", languages: [tokPisin] }),
        shelfBook({ title: "Cat", languages: [english] }),
    ]);

    // "Picture Book" would sort before "Tok Pisin", but its row is last.
    await expect
        .poll(() => getBookRows(page))
        .toEqual([
            { heading: kEnglish, books: ["Cat"] },
            { heading: kTokPisin, books: ["Kanga"] },
            { heading: kPictureBook, books: ["Only Pictures"] },
        ]);
});

test("a by-language row shows a book only once when the library has near-duplicates of it", async ({
    page,
    fakeLibrary,
}) => {
    // Near-duplicates: the same images, page count, features and edition.
    const sameBook = {
        bookHashFromImages: "the-same-images",
        pageCount: 12,
        features: ["talkingBook", "talkingBook:en"],
        edition: "",
    };
    await openCollectionOf(page, fakeLibrary, {}, [
        shelfBook({
            ...sameBook,
            title: "Goat, first upload",
            languages: [english],
        }),
        shelfBook({
            ...sameBook,
            title: "Goat, second upload",
            languages: [english, french],
            titles: { en: "Goat, second upload", fr: "Chèvre" },
        }),
        // Not a near-duplicate: it has another page count.
        shelfBook({
            ...sameBook,
            pageCount: 16,
            title: "Goat, longer",
            languages: [english],
        }),
    ]);

    // Of the near-duplicates, the row shows the newest; the one with another page count shows too.
    await expect
        .poll(() => getBookRows(page))
        .toEqual([
            {
                heading: kEnglish,
                books: ["Goat, longer", "Goat, second upload"],
            },
            { heading: kFrench, books: ["Chèvre"] },
        ]);
});

test("a by-language collection of books with a feature puts each book only in the rows of the languages that it has the feature in", async ({
    page,
    fakeLibrary,
}) => {
    // Talking books are talking books in particular languages ("talkingBook:en").
    await openCollectionOf(
        page,
        fakeLibrary,
        { filter: { feature: "talkingBook" } },
        [
            shelfBook({
                title: "Talks in both",
                titles: { en: "Talks in both", fr: "Parle dans les deux" },
                languages: [english, french],
                features: ["talkingBook", "talkingBook:en", "talkingBook:fr"],
            }),
            shelfBook({
                title: "Talks in English",
                titles: { en: "Talks in English", fr: "Parle en anglais" },
                languages: [french, english],
                features: ["talkingBook", "talkingBook:en"],
            }),
            // Has the feature in none of its languages: it goes in the row of its first language,
            // the language of its PDF (lang1Tag) when it has one.
            shelfBook({
                title: "Talks in none, PDF in French",
                titles: {
                    de: "Spricht in keiner",
                    fr: "Talks in none, PDF in French",
                },
                languages: [german, french],
                lang1Tag: "fr",
                features: ["talkingBook"],
            }),
            // ...and in the row of the first of its languages when it has no PDF language.
            shelfBook({
                title: "Talks in none, no PDF",
                languages: [swahili, english],
                features: ["talkingBook"],
                lang1Tag: null,
            }),
            // Not a talking book, so not in the collection.
            shelfBook({ title: "Silent", languages: [english] }),
        ]
    );

    await expect
        .poll(() => getBookRows(page))
        .toEqual([
            {
                heading: kEnglish,
                books: ["Talks in English", "Talks in both"],
            },
            {
                heading: kFrench,
                books: ["Talks in none, PDF in French", "Parle dans les deux"],
            },
            { heading: kSwahili, books: ["Talks in none, no PDF"] },
        ]);
});

// The collection's sort setting (Contentful's bookSortOrder), and the order each row then shows.
// Every book is in English and French, with a title in each, and the English and French titles sort
// in different orders; they are declared oldest first.
// What each row shows when the newest book comes first.
const kNewestFirst = {
    english: ["Apple", "10 Bananas", "3 Cherries"],
    french: ["1 Pomme", "10 Bananes", "3 Cerises"],
};
const kSortCases: {
    bookSortOrder?: BookOrderingScheme;
    what: string;
    english: string[];
    french: string[];
}[] = [
    {
        bookSortOrder: undefined,
        what: "newest first, when the collection sets no order",
        ...kNewestFirst,
    },
    {
        bookSortOrder: BookOrderingScheme.NewestCreationsFirst,
        what: "newest first",
        ...kNewestFirst,
    },
    {
        bookSortOrder: BookOrderingScheme.TitleAlphabetical,
        what: "by the title in the row's language, numbers by their value",
        english: ["3 Cherries", "10 Bananas", "Apple"],
        french: ["1 Pomme", "3 Cerises", "10 Bananes"],
    },
    {
        bookSortOrder: BookOrderingScheme.TitleAlphaIgnoringNumbers,
        what:
            "by the title in the row's language, after any number it starts with",
        english: ["Apple", "10 Bananas", "3 Cherries"],
        french: ["10 Bananes", "3 Cerises", "1 Pomme"],
    },
];

for (const sortCase of kSortCases)
    test(`a by-language row sorts its books ${sortCase.what}`, async ({
        page,
        fakeLibrary,
    }) => {
        await openCollectionOf(
            page,
            fakeLibrary,
            { bookSortOrder: sortCase.bookSortOrder },
            [
                shelfBook({
                    titles: { en: "3 Cherries", fr: "3 Cerises" },
                    languages: [english, french],
                }),
                shelfBook({
                    titles: { en: "10 Bananas", fr: "10 Bananes" },
                    languages: [english, french],
                }),
                shelfBook({
                    titles: { en: "Apple", fr: "1 Pomme" },
                    languages: [english, french],
                }),
            ]
        );

        await expect
            .poll(() => getBookRows(page))
            .toEqual([
                { heading: kEnglish, books: sortCase.english },
                { heading: kFrench, books: sortCase.french },
            ]);
    });

test("a by-language collection's banner says how many books it has in how many languages", async ({
    page,
    fakeLibrary,
}) => {
    await openCollectionOf(page, fakeLibrary, {}, [
        shelfBook({ title: "Cat", languages: [english] }),
        shelfBook({
            titles: { de: "Hund", en: "Dog" },
            languages: [german, english],
        }),
        shelfBook({ title: "Ndege", languages: [swahili] }),
        shelfBook({ title: "Only Pictures", languages: [] }),
        // Not on the collection's bookshelf.
        fakeBook({ title: "Elsewhere", languages: [tokPisin] }),
    ]);

    // Four books; English, German, Swahili, and the picture books' row.
    await expect
        .poll(() => getBooksAndLanguagesCount(page))
        .toEqual({ books: 4, languages: 4 });
});

// The layouts that show a card for each language, and what a language's page then shows.
const kCardLayouts = [
    "by-language-cards",
    "by-language-cards/by-topic",
    "by-language-cards/by-level",
] as const;

for (const layout of kCardLayouts)
    test(`a ${layout} collection has a card for each language with its number of books, and a card opens that language's books`, async ({
        page,
        fakeLibrary,
    }) => {
        await openCollectionOf(page, fakeLibrary, { layout }, [
            shelfBook({
                title: "Cat",
                languages: [english],
                tags: ["topic:Animal Stories", "level:1"],
            }),
            shelfBook({
                titles: { de: "Hund", en: "Dog" },
                languages: [german, english],
                tags: ["topic:Health", "level:2"],
            }),
            shelfBook({ title: "Kanga", languages: [tokPisin] }),
            shelfBook({ title: "Only Pictures", languages: [] }),
        ]);

        // One card per language, in the order of the rows of a by-language page, each with the
        // number of books in that language.
        await expect
            .poll(() => getCollectionCards(page))
            .toEqual([
                { label: kEnglish, bookCount: 2 },
                { label: kGerman, bookCount: 1 },
                { label: kTokPisin, bookCount: 1 },
                { label: kPictureBook, bookCount: 1 },
            ]);
        await expect
            .poll(() => getBooksAndLanguagesCount(page))
            .toEqual({ books: 4, languages: 4 });

        // A card opens a page of that language's books, with their titles in that language.
        await openCollectionCard(page, kEnglish);
        await expect
            .poll(async () => (await getAllBookTitles(page)).sort())
            .toEqual(["Cat", "Dog"]);
    });

// A collection's "languages without groups" (Contentful's languagesWithoutGroups): languages that get
// no row or card of their own. A book in one of them still shows under its other languages.
// "Kanga" has its own image hash, so that a test can add a near-duplicate of it.
const kanga = {
    title: "Kanga",
    languages: [tokPisin],
    bookHashFromImages: "kanga-images",
};
const kBooksWithEnglishInMost = [
    shelfBook({ title: "Cat", languages: [english] }),
    shelfBook({
        titles: { de: "Hund", en: "Dog" },
        languages: [german, english],
    }),
    shelfBook({
        titles: { sw: "Ndege", en: "Bird" },
        languages: [english, swahili],
    }),
    shelfBook(kanga),
];

test("a by-language collection gives no row to its languages without groups, and their bilingual books stay in their other rows", async ({
    page,
    fakeLibrary,
}) => {
    await openCollectionOf(
        page,
        fakeLibrary,
        { fields: { languagesWithoutGroups: ["en"] } },
        [
            ...kBooksWithEnglishInMost,
            // A near-duplicate of "Kanga": its row shows one of them.
            shelfBook(kanga),
        ]
    );

    // No English row; "Cat", in English only, is left out.
    await expect
        .poll(() => getBookRows(page))
        .toEqual([
            { heading: kGerman, books: ["Hund"] },
            { heading: kSwahili, books: ["Ndege"] },
            { heading: kTokPisin, books: ["Kanga"] },
        ]);
    // The banner counts only the languages shown and the books in them. Like each card's count, it
    // counts both records of "Kanga".
    await expect
        .poll(() => getBooksAndLanguagesCount(page))
        .toEqual({ books: 4, languages: 3 });
});

for (const layout of kCardLayouts)
    test(`a ${layout} collection gives no card to its languages without groups`, async ({
        page,
        fakeLibrary,
    }) => {
        await openCollectionOf(
            page,
            fakeLibrary,
            { layout, fields: { languagesWithoutGroups: ["en"] } },
            kBooksWithEnglishInMost
        );

        await expect
            .poll(() => getCollectionCards(page))
            .toEqual([
                { label: kGerman, bookCount: 1 },
                { label: kSwahili, bookCount: 1 },
                { label: kTokPisin, bookCount: 1 },
            ]);
        await expect
            .poll(() => getBooksAndLanguagesCount(page))
            .toEqual({ books: 3, languages: 3 });
    });

test("a by-language collection of books with a feature counts only the books that its shown rows hold, when some languages get no row", async ({
    page,
    fakeLibrary,
}) => {
    await openCollectionOf(
        page,
        fakeLibrary,
        {
            filter: { feature: "talkingBook" },
            fields: { languagesWithoutGroups: ["en"] },
        },
        [
            // Talks only in English, which gets no row, so no row holds it, though it is in French too.
            shelfBook({
                titles: { en: "Talks in English", fr: "Parle en anglais" },
                languages: [english, french],
                features: ["talkingBook", "talkingBook:en"],
            }),
            shelfBook({
                title: "Parle en français",
                languages: [french],
                features: ["talkingBook", "talkingBook:fr"],
            }),
        ]
    );

    await expect
        .poll(() => getBookRows(page))
        .toEqual([{ heading: kFrench, books: ["Parle en français"] }]);
    await expect
        .poll(() => getBooksAndLanguagesCount(page))
        .toEqual({ books: 1, languages: 1 });
});
