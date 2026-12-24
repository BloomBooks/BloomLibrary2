import type { Page } from "@playwright/test";
import { kTopicList } from "../src/model/ClosedVocabularies";
import { expect, test } from "./fixtures";
import {
    fakeBook,
    fakeCollection,
    fakeLanguage,
    FakeBook,
    FakeBookOptions,
} from "./fakeLibrary/data";
import type { FakeLibrary } from "./fakeLibrary/fakeLibrary";
import {
    getAllBookTitles,
    getBookCount,
    getBookRows,
    getCollectionCards,
    getCollectionHeading,
    getRowsWithMoreCard,
    openCollectionCard,
    openCollectionPage,
} from "./helpers/collectionPage";

// The pages that the site makes for a language (`/language:<code>`), a topic (`/topic:<name>`),
// part of a collection narrowed by level or topic in its address (`<urlKey>/:level:1/:topic:Math`,
// CollectionSubsetPage.tsx), the Topics collection's cards, and the pages of books with a feature.
// Every test runs on the fake library, so it declares the collections and books itself; the
// collections that the site's own Contentful space holds for these pages are declared as they are
// there (their layout, label and filter). languageAndFilterPagesOnDev.e2e.ts checks that dev's
// server finds the same books.

const english = fakeLanguage("en", "English");
const french = fakeLanguage("fr", "français", { englishName: "French" });
const swahili = fakeLanguage("sw", "Kiswahili", { englishName: "Swahili" });

// Contentful's templates for the pages of a language and of a topic.
const languageTemplate = () =>
    fakeCollection({
        urlKey: "[Template Language Collection]",
        label: "$1",
        layout: "by-topic",
        filter: { rebrand: false },
    });
const topicTemplate = () =>
    fakeCollection({
        urlKey: "[Template Topic Collection]",
        label: "$1",
        layout: "by-language",
        filter: { rebrand: false },
    });

const kShelfUrlKey = "filter-test";
const kShelfLabel = "Filter Test";
const kShelfTag = `bookshelf:${kShelfUrlKey}`;

/** A book on the test collection's bookshelf. */
function shelfBook(options: FakeBookOptions) {
    return fakeBook({
        languages: [english],
        ...options,
        tags: [kShelfTag, ...(options.tags ?? [])],
    });
}

/** Put the test collection (by topic, as most are), with these books, in the library. */
function addShelf(fakeLibrary: FakeLibrary, books: FakeBook[]) {
    fakeLibrary.add({
        collections: [
            fakeCollection({
                urlKey: kShelfUrlKey,
                label: kShelfLabel,
                layout: "by-topic",
                filter: { tag: kShelfTag },
            }),
        ],
        books,
    });
}

/** Open the page of the test collection's part that `filters` name, such as ":topic:Math". */
async function openShelfPart(page: Page, ...filters: string[]) {
    await openCollectionPage(page, [kShelfUrlKey, ...filters].join("/"));
}

test("a language's page is named for the language and lists only the books in it, each under its title in that language", async ({
    page,
    fakeLibrary,
}) => {
    fakeLibrary.add({
        collections: [
            languageTemplate(),
            // A language that has its own collection in Contentful, with its own name for it.
            fakeCollection({
                urlKey: "language:sw",
                label: "Kiswahili cha Afrika Mashariki",
                layout: "by-topic",
            }),
        ],
        books: [
            fakeBook({
                titles: { en: "Counting", fr: "Compter" },
                languages: [english, french],
                tags: ["topic:Math"],
            }),
            fakeBook({
                title: "Le chat",
                languages: [french],
                tags: ["topic:Health"],
            }),
            fakeBook({ title: "English Only", languages: [english] }),
            fakeBook({ title: "Hesabu", languages: [swahili] }),
        ],
    });

    // No collection of its own: the template's "$1" becomes the language's names.
    await openCollectionPage(page, "language:fr");
    expect(await getCollectionHeading(page)).toBe("French (français) books");
    // The page lays its books out by topic, as the template says, and a book in two languages
    // shows its French title.
    await expect
        .poll(() => getBookRows(page))
        .toEqual([
            { heading: "French (français) - Health", books: ["Le chat"] },
            { heading: "French (français) - Math", books: ["Compter"] },
        ]);

    await openCollectionPage(page, "language:sw");
    expect(await getCollectionHeading(page)).toBe(
        "Kiswahili cha Afrika Mashariki books"
    );
    await expect.poll(() => getAllBookTitles(page)).toEqual(["Hesabu"]);
});

test("a topic's page lists only the books with that topic, in a row for each language", async ({
    page,
    fakeLibrary,
}) => {
    fakeLibrary.add({
        collections: [topicTemplate()],
        books: [
            fakeBook({
                titles: { en: "Counting", fr: "Compter" },
                languages: [english, french],
                tags: ["topic:Math"],
            }),
            fakeBook({
                title: "Adding",
                languages: [english],
                tags: ["topic:Math"],
            }),
            fakeBook({
                title: "Washing Hands",
                languages: [english],
                tags: ["topic:Health"],
            }),
            fakeBook({ title: "No Topic", languages: [english] }),
        ],
    });
    await openCollectionPage(page, "topic:Math");
    expect(await getCollectionHeading(page)).toBe("Math");
    await expect
        .poll(() => getBookRows(page))
        .toEqual([
            { heading: "English", books: ["Adding", "Counting"] },
            { heading: "French (français)", books: ["Compter"] },
        ]);
});

test("a collection's part for a topic lists the collection's books with that topic by level, and its part for Other the books with no topic", async ({
    page,
    fakeLibrary,
}) => {
    addShelf(fakeLibrary, [
        shelfBook({ title: "Counting", tags: ["topic:Math", "level:1"] }),
        shelfBook({ title: "Adding", tags: ["topic:Math", "level:2"] }),
        // Its level is the one that Bloom worked out, since nobody set one.
        shelfBook({
            title: "Fractions",
            tags: ["topic:Math", "computedLevel:2"],
        }),
        shelfBook({
            title: "Washing Hands",
            tags: ["topic:Health", "level:1"],
        }),
        shelfBook({ title: "No Topic", tags: ["level:1"] }),
        // Math, but not on the collection's bookshelf.
        fakeBook({
            title: "Elsewhere",
            languages: [english],
            tags: ["topic:Math", "level:1"],
        }),
    ]);

    await openShelfPart(page, ":topic:Math");
    await expect
        .poll(() => getBookRows(page))
        .toEqual([
            { heading: "Level 1", books: ["Counting"] },
            { heading: "Level 2", books: ["Fractions", "Adding"] },
        ]);
    await expect.poll(() => getBookCount(page)).toBe(3);

    await openShelfPart(page, ":topic:Other");
    await expect
        .poll(() => getBookRows(page))
        .toEqual([{ heading: "Level 1", books: ["No Topic"] }]);
});

test("filters chain in the address: a level narrows to a row for each topic, and a level with a topic lists all their books in one group", async ({
    page,
    fakeLibrary,
}) => {
    // More level 1 Math books than a row shows (20), so that the page of both filters shows
    // whether it lists them all.
    const levelOneMath = Array.from({ length: 21 }, (_, i) =>
        shelfBook({
            title: `Counting ${String(i + 1).padStart(2, "0")}`,
            tags: ["topic:Math", "level:1"],
        })
    );
    // Newest first, as nothing else is set (the last book declared is the newest).
    const levelOneMathTitles = levelOneMath.map((b) => b.title).reverse();
    addShelf(fakeLibrary, [
        ...levelOneMath,
        shelfBook({ title: "Adding", tags: ["topic:Math", "level:2"] }),
        shelfBook({
            title: "Washing Hands",
            tags: ["topic:Health", "level:1"],
        }),
        shelfBook({ title: "No Topic", tags: ["computedLevel:1"] }),
    ]);

    await openShelfPart(page, ":level:1");
    await expect
        .poll(async () => (await getBookRows(page)).map((row) => row.heading))
        .toEqual([
            `${kShelfLabel} - Level 1 - Health`,
            `${kShelfLabel} - Level 1 - Math`,
            `${kShelfLabel} - Level 1 - Other`,
        ]);
    await expect.poll(() => getBookCount(page)).toBe(23);

    // In either order, the two filters list the books that have both, in one group of all of them.
    for (const filters of [
        [":level:1", ":topic:Math"],
        [":topic:Math", ":level:1"],
    ]) {
        await openShelfPart(page, ...filters);
        await expect
            .poll(async () => (await getBookRows(page)).map((row) => row.books))
            .toEqual([levelOneMathTitles]);
        expect(await getRowsWithMoreCard(page)).toEqual([]);
        await expect.poll(() => getBookCount(page)).toBe(21);
    }
});

test("the Topics collection shows a card for each topic with its number of books, and a card opens that topic's page", async ({
    page,
    fakeLibrary,
}) => {
    const topics = fakeCollection({
        urlKey: "topics",
        label: "Topics",
        layout: "row-of-cards-with-just-labels",
    });
    fakeLibrary.add({
        collections: [
            topicTemplate(),
            topics,
            // A page that holds the Topics collection, as the home page does.
            fakeCollection({
                urlKey: "topics-holder",
                layout: "no-books",
                childCollections: [topics],
            }),
        ],
        books: [
            fakeBook({
                title: "Counting",
                languages: [english],
                tags: ["topic:Math"],
            }),
            fakeBook({
                title: "Adding",
                languages: [english],
                tags: ["topic:Math"],
            }),
            fakeBook({
                title: "Washing Hands",
                languages: [english],
                tags: ["topic:Health"],
            }),
        ],
    });
    await openCollectionPage(page, "topics-holder");
    const expectedCards = [...kTopicList].sort().map((topic) => ({
        label: topic,
        bookCount: { Math: 2, Health: 1 }[topic] ?? 0,
    }));
    await expect.poll(() => getCollectionCards(page)).toEqual(expectedCards);

    await openCollectionCard(page, "Math");
    expect(await getCollectionHeading(page)).toBe("Math");
    await expect
        .poll(() => getAllBookTitles(page))
        .toEqual(["Adding", "Counting"]);
});

test("a feature's page of language cards counts, in each language, the books that have the feature in it, and a card opens them", async ({
    page,
    fakeLibrary,
}) => {
    // As Contentful has them.
    const signLanguage = fakeCollection({
        urlKey: "sign-language",
        label: "Sign Language",
        layout: "by-language-cards",
        filter: { feature: "signLanguage", rebrand: "false" },
    });
    const activities = fakeCollection({
        urlKey: "activities",
        label: "Activity",
        layout: "by-language-cards",
        filter: { feature: "activity OR quiz", rebrand: "false" },
    });
    fakeLibrary.add({
        collections: [signLanguage, activities],
        books: [
            // A sign language video in French only.
            fakeBook({
                titles: { en: "Signs", fr: "Signes" },
                languages: [english, french],
                features: ["signLanguage", "signLanguage:fr"],
            }),
            fakeBook({
                title: "Signs Too",
                languages: [french],
                features: ["signLanguage", "signLanguage:fr"],
                // The site shows no language until the library's list of tags has come, and a real
                // library always has tags.
                tags: ["topic:Fiction"],
            }),
            // Activities: a book with an activity, one with a quiz, and one with neither.
            fakeBook({
                title: "Matching Game",
                languages: [english, french],
                features: ["activity"],
            }),
            fakeBook({
                title: "Quiz",
                languages: [english],
                features: ["quiz"],
            }),
            fakeBook({ title: "Plain", languages: [english, swahili] }),
        ],
    });

    await openCollectionPage(page, "sign-language");
    await expect
        .poll(() => getCollectionCards(page))
        .toEqual([{ label: "French (français)", bookCount: 2 }]);
    await openCollectionCard(page, "French (français)");
    await expect
        .poll(async () => (await getAllBookTitles(page)).sort())
        .toEqual(["Signes", "Signs Too"]);

    await openCollectionPage(page, "activities");
    await expect
        .poll(() => getCollectionCards(page))
        .toEqual([
            { label: "English", bookCount: 2 },
            { label: "French (français)", bookCount: 1 },
        ]);
    await openCollectionCard(page, "English");
    await expect
        .poll(async () => (await getAllBookTitles(page)).sort())
        .toEqual(["Matching Game", "Quiz"]);
});

test("a feature's page of language rows lists a feature that belongs to the whole book in the row of each of the book's languages", async ({
    page,
    fakeLibrary,
}) => {
    fakeLibrary.add({
        collections: [
            // As Contentful has it.
            fakeCollection({
                urlKey: "motion",
                label: "Motion",
                layout: "by-language",
                filter: { feature: "motion", rebrand: false },
            }),
        ],
        books: [
            fakeBook({
                titles: { en: "Moving", fr: "Bouger" },
                languages: [english, french],
                features: ["motion"],
            }),
            // The site shows no language until the library's list of tags has come, and a real
            // library always has tags.
            fakeBook({
                title: "Still",
                languages: [english],
                tags: ["topic:Fiction"],
            }),
        ],
    });
    await openCollectionPage(page, "motion");
    await expect
        .poll(() => getBookRows(page))
        .toEqual([
            { heading: "English", books: ["Moving"] },
            { heading: "French (français)", books: ["Bouger"] },
        ]);
});
