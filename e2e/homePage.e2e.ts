import { expect, test } from "./fixtures";
import {
    fakeBanner,
    fakeBook,
    fakeCollection,
    fakeContentfulPage,
    fakeLanguage,
    FakeLanguage,
} from "./fakeLibrary/data";
import type { FakeLibrary } from "./fakeLibrary/fakeLibrary";
import {
    getBookRows,
    getCollectionCards,
    openCollectionPage,
} from "./helpers/collectionPage";
import {
    getBanner,
    getLanguageChooserCards,
    getLanguageChooserCount,
    getLanguageChooserMessage,
    isPageNotFoundShown,
    openHomePage,
    typeInLanguageChooser,
} from "./helpers/homePage";
import {
    chooseHeaderTab,
    clickHeaderLogo,
    getChosenHeaderTab,
    getHeaderColor,
} from "./helpers/header";
import { getPagePath } from "./helpers/searchPage";

// The home page (the Contentful collection "root.read", CollectionPage.tsx): its banner, and its
// child collections in Contentful's order, one of which is the language chooser "Find Books By
// Language" (LanguageGroup.tsx), whose cards come from the language table, merged by code and
// ordered by how many books each language has (getCleanedAndOrderedLanguageList in Language.ts).
// Then the header (Header.tsx, ThemeForLocation.tsx): its tabs and logo, which tab is chosen and
// which color the header takes in each part of the site; and the page that an address that matches
// nothing shows. Every test runs on the fake library, so it declares the home page's collections
// and the books itself.

const english = fakeLanguage("en", "English");
const french = fakeLanguage("fr", "français", { englishName: "French" });
const swahili = fakeLanguage("sw", "Kiswahili", { englishName: "Swahili" });
const tokPisin = fakeLanguage("tpi", "Tok Pisin");

const kNewArrivals = "New Arrivals";
const kNewArrivalsShelf = "bookshelf:new-arrivals";

// The site shows no language until the tag table holds a tag (CacheProvider.tsx), as the real one
// always does, so every book has a topic.
const kTopic = "topic:Story Book";

/** `count` books in `language`, titled after it. */
function booksIn(language: FakeLanguage, count: number, tags: string[] = []) {
    return Array.from({ length: count }, (_, i) =>
        fakeBook({
            title: `${language.isoCode} book ${i + 1}`,
            languages: [language],
            tags: [kTopic, ...tags],
        })
    );
}

/**
 * Put the home page in the library: "root.read" with its banner, the language chooser, a row of the
 * books on the "new-arrivals" shelf, and a row of cards of two collections, in that order; the
 * template of a language's page; the Resources section's page; and the About page.
 */
function declareSite(fakeLibrary: FakeLibrary) {
    const banner = fakeBanner({
        title: "Free books in many languages",
        description: "Read them, translate them, share them.",
    });
    const chooser = fakeCollection({
        urlKey: "language-chooser",
        layout: "no-books",
    });
    const newArrivals = fakeCollection({
        urlKey: "new-arrivals",
        label: kNewArrivals,
        layout: "all-books",
        filter: { tag: kNewArrivalsShelf },
    });
    const shelf = (urlKey: string, label: string) =>
        fakeCollection({
            urlKey,
            label,
            layout: "by-level",
            filter: { tag: `bookshelf:${urlKey}` },
        });
    const health = shelf("health", "Health");
    const math = shelf("math", "Math");
    const featured = fakeCollection({
        urlKey: "featured",
        label: "Featured",
        layout: "row-of-cards-with-just-labels-and-book-count",
        childCollections: [health, math],
    });
    fakeLibrary.add({
        collections: [
            fakeCollection({
                urlKey: "root.read",
                label: "Read",
                layout: "no-books",
                banner,
                childCollections: [chooser, newArrivals, featured],
            }),
            banner,
            chooser,
            newArrivals,
            featured,
            health,
            math,
            fakeCollection({
                urlKey: "[Template Language Collection]",
                label: "$1",
                layout: "by-level",
            }),
            fakeCollection({
                urlKey: "resources",
                label: "Resources",
                layout: "no-books",
            }),
            fakeCollection({
                urlKey: "resources-for-the-blind",
                label: "Resources for the Blind",
                layout: "all-books",
                filter: { tag: "bookshelf:resources-for-the-blind" },
            }),
            fakeContentfulPage({
                urlKey: "about",
                label: "About Bloom",
                markdownBody: "Bloom makes it easy to create simple books.",
            }),
        ],
    });
}

test.beforeEach(({ fakeLibrary }) => {
    declareSite(fakeLibrary);
});

test("the home page shows its banner, then its child collections in Contentful's order: the language chooser, a row of books and a row of collection cards", async ({
    page,
    fakeLibrary,
}) => {
    const [dog, cat] = [
        fakeBook({
            title: "Dog",
            languages: [english],
            tags: [kNewArrivalsShelf],
        }),
        fakeBook({
            title: "Cat",
            languages: [english],
            tags: [kNewArrivalsShelf],
        }),
    ];
    fakeLibrary.add({
        books: [
            dog,
            cat,
            ...booksIn(swahili, 2, ["bookshelf:health"]),
            ...booksIn(french, 1, ["bookshelf:math"]),
            // a book on no shelf of the home page
            fakeBook({ title: "Elsewhere", languages: [english] }),
        ],
    });
    await openHomePage(page);

    expect(await getBanner(page)).toEqual({
        title: "Free books in many languages",
        description: "Read them, translate them, share them.",
    });
    await expect
        .poll(async () => (await getBookRows(page)).map((row) => row.heading))
        .toEqual(["Find Books By Language", kNewArrivals, "Featured"]);
    await expect
        .poll(async () =>
            (await getBookRows(page))
                .find((row) => row.heading === kNewArrivals)
                ?.books.slice()
                .sort()
        )
        .toEqual(["Cat", "Dog"]);
    await expect
        .poll(() => getCollectionCards(page))
        .toEqual([
            { label: "Health", bookCount: 2 },
            { label: "Math", bookCount: 1 },
        ]);
});

test("the language chooser shows a card for each language that has books, the one with the most books first, each with its count", async ({
    page,
    fakeLibrary,
}) => {
    // Swahili and Tok Pisin have as many books as each other, so they go by name.
    const german = fakeLanguage("de", "Deutsch", { usageCount: 0 });
    fakeLibrary.add({
        books: [
            ...booksIn(english, 1),
            ...booksIn(tokPisin, 2),
            ...booksIn(french, 4),
            ...booksIn(swahili, 2),
            // The language table says that German has no books, as it does once its last book is
            // deleted, though a book still points to it.
            ...booksIn(german, 1),
        ],
    });
    await openHomePage(page);

    await expect
        .poll(() => getLanguageChooserCards(page))
        .toEqual([
            {
                href: "/language:fr",
                name: "français",
                otherNames: "French",
                bookCount: 4,
            },
            {
                href: "/language:sw",
                name: "Kiswahili",
                otherNames: "Swahili",
                bookCount: 2,
            },
            {
                href: "/language:tpi",
                name: "Tok Pisin",
                otherNames: "",
                bookCount: 2,
            },
            {
                href: "/language:en",
                name: "English",
                otherNames: "",
                bookCount: 1,
            },
        ]);
    expect(await getLanguageChooserCount(page)).toBe(4);
});

test("typing in the language chooser narrows its cards to the languages whose name, English name or code matches, and says so when none does", async ({
    page,
    fakeLibrary,
}) => {
    // German's English name shares nothing with its own name or its code.
    const german = fakeLanguage("de", "Deutsch", { englishName: "German" });
    fakeLibrary.add({
        books: [
            ...booksIn(english, 3),
            ...booksIn(french, 2),
            ...booksIn(german, 1),
            ...booksIn(swahili, 1),
            ...booksIn(tokPisin, 1),
        ],
    });
    await openHomePage(page);
    await expect.poll(() => getLanguageChooserCount(page)).toBe(5);
    const shownNames = async () =>
        (await getLanguageChooserCards(page)).map((card) => card.name);

    // the language's own name
    await typeInLanguageChooser(page, "Kiswa");
    await expect.poll(shownNames).toEqual(["Kiswahili"]);
    // its English name
    await typeInLanguageChooser(page, "Germa");
    await expect.poll(shownNames).toEqual(["Deutsch"]);
    // its code
    await typeInLanguageChooser(page, "tpi");
    await expect.poll(shownNames).toEqual(["Tok Pisin"]);

    await typeInLanguageChooser(page, "Xyzzy");
    await expect.poll(shownNames).toEqual([]);
    expect(await getLanguageChooserMessage(page)).toBe(
        "We could not find any book with languages matching Xyzzy"
    );

    // Emptying the box shows every language again.
    await typeInLanguageChooser(page, "");
    await expect
        .poll(shownNames)
        .toEqual(["English", "français", "Deutsch", "Kiswahili", "Tok Pisin"]);
    expect(await getLanguageChooserMessage(page)).toBeUndefined();
});

test("a language whose code has several records with different names shows one card, with the name of the record that has the most books and the books of all of them", async ({
    page,
    fakeLibrary,
}) => {
    // Uploaders named Spanish three ways; each name is a record of its own in the language table.
    const espanol = fakeLanguage("es", "español", { englishName: "Spanish" });
    const castellano = fakeLanguage("es", "castellano");
    const spanish = fakeLanguage("es", "Spanish");
    fakeLibrary.add({
        books: [
            ...booksIn(castellano, 1),
            ...booksIn(espanol, 3),
            ...booksIn(spanish, 1),
            ...booksIn(english, 4),
        ],
    });
    await openHomePage(page);

    await expect
        .poll(() => getLanguageChooserCards(page))
        .toEqual([
            {
                href: "/language:es",
                name: "español",
                otherNames: "Spanish",
                bookCount: 5,
            },
            {
                href: "/language:en",
                name: "English",
                otherNames: "",
                bookCount: 4,
            },
        ]);
    expect(await getLanguageChooserCount(page)).toBe(2);
});

test("the header's tabs and logo go to their pages, and the tab of the page's part of the site is chosen", async ({
    page,
    fakeLibrary,
}) => {
    fakeLibrary.add({ books: booksIn(english, 1) });
    await openHomePage(page);
    expect(await getChosenHeaderTab(page)).toBe("Read");

    await chooseHeaderTab(page, "Resources");
    expect(await getPagePath(page)).toBe("/resources");
    expect(await getChosenHeaderTab(page)).toBe("Resources");

    await chooseHeaderTab(page, "About");
    expect(await getPagePath(page)).toBe("/page/resources/about");
    await expect(
        page.getByRole("heading", { name: "About Bloom" })
    ).toBeVisible();
    expect(await getChosenHeaderTab(page)).toBe("About");

    await chooseHeaderTab(page, "Read");
    expect(await getPagePath(page)).toBe("/read");
    expect(await getBanner(page)).toMatchObject({
        title: "Free books in many languages",
    });
    expect(await getChosenHeaderTab(page)).toBe("Read");

    await chooseHeaderTab(page, "About");
    await clickHeaderLogo(page);
    expect(await getBanner(page)).toMatchObject({
        title: "Free books in many languages",
    });
    expect(await getChosenHeaderTab(page)).toBe("Read");
});

test("a collection's page under Resources, also by its old address under create, takes the Resources tab and color; a collection whose name only starts with resources does not", async ({
    page,
    fakeLibrary,
}) => {
    fakeLibrary.add({
        books: booksIn(english, 1, ["bookshelf:resources-for-the-blind"]),
    });
    await openHomePage(page);
    const readColor = await getHeaderColor(page);
    await chooseHeaderTab(page, "Resources");
    const resourcesColor = await getHeaderColor(page);
    expect(resourcesColor).not.toBe(readColor);

    // A collection in the Resources section, by the address it had when the section was "create".
    await openCollectionPage(page, "create/resources-for-the-blind");
    expect(await getPagePath(page)).toBe("/resources/resources-for-the-blind");
    expect(await getChosenHeaderTab(page)).toBe("Resources");
    expect(await getHeaderColor(page)).toBe(resourcesColor);

    // The same collection outside the section.
    await openCollectionPage(page, "resources-for-the-blind");
    expect(await getChosenHeaderTab(page)).toBe("Read");
    expect(await getHeaderColor(page)).toBe(readColor);
});

test("an address that matches no collection or page shows that the page cannot be found", async ({
    page,
    fakeLibrary,
}) => {
    fakeLibrary.add({ books: booksIn(english, 1) });
    await page.goto("/no-such-collection");
    await expect.poll(() => isPageNotFoundShown(page)).toBe(true);
    // under a collection that exists
    await page.goto("/resources/no-such-collection");
    await expect.poll(() => isPageNotFoundShown(page)).toBe(true);
    // a page of the site's own content that Contentful does not have
    await page.goto("/page/resources/no-such-page");
    await expect.poll(() => isPageNotFoundShown(page)).toBe(true);

    await openHomePage(page);
    expect(await isPageNotFoundShown(page)).toBe(false);
});
