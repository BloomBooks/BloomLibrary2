import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { fakeBook, fakeCollection, fakeLanguage } from "./fakeLibrary/data";
import type { FakeLibrary } from "./fakeLibrary/fakeLibrary";
import {
    getBookRows,
    getBreadcrumbs,
    getCollectionCards,
    getCollectionHeading,
    openCollectionPage,
} from "./helpers/collectionPage";
import { getHeaderTabs } from "./helpers/header";

// The language of the site's own text (src/localization/LocalizationProvider.tsx and
// GetLocalizations.ts): the site asks for Crowdin's translation files of the browser's first
// language, and shows each string that they translate in that language and every other string in
// English. A collection's name is such a string too, "collection.<urlKey>"
// (src/localization/CollectionLabel.tsx), so it comes in the site's language where Crowdin has it,
// and as Contentful names it otherwise. Every test runs on the fake library, which holds the
// translations that a test declares (`siteTranslations`).

const english = fakeLanguage("en", "English");

const kNewArrivals = fakeCollection({
    urlKey: "new-arrivals",
    label: "New Arrivals",
    layout: "all-books",
    filter: { tag: "bookshelf:new-arrivals" },
});
const shelf = (urlKey: string, label: string) =>
    fakeCollection({
        urlKey,
        label,
        layout: "by-level",
        filter: { tag: `bookshelf:${urlKey}` },
    });
const kHealth = shelf("health", "Health");
const kMath = shelf("math", "Math");
const kFeatured = fakeCollection({
    urlKey: "featured",
    label: "Featured",
    layout: "row-of-cards-with-just-labels-and-book-count",
    childCollections: [kHealth, kMath],
});
const kReadingRoom = fakeCollection({
    urlKey: "reading-room",
    label: "Reading Room",
    layout: "no-books",
    childCollections: [kNewArrivals, kFeatured],
});

/** French for some of the site's text and some of the collections' names, and none for the rest. */
const kFrench = {
    "header.read": "Lire",
    "header.resources": "Ressources",
    "collection.reading-room": "Salle de lecture",
    "collection.new-arrivals": "Nouveautés",
    "collection.health": "Santé",
};

/** Put the collection "reading-room" in the library, with a row of books and a row of cards of two
 * collections, and French translations of part of the site's text. */
function declareLibrary(fakeLibrary: FakeLibrary) {
    fakeLibrary.add({
        collections: [kReadingRoom, kNewArrivals, kFeatured, kHealth, kMath],
        books: [
            fakeBook({
                title: "Dog",
                languages: [english],
                tags: ["bookshelf:new-arrivals"],
            }),
            fakeBook({
                title: "Cat",
                languages: [english],
                tags: ["bookshelf:health", "bookshelf:math"],
            }),
        ],
        siteTranslations: { fr: kFrench },
    });
}

/** What the page shows of the site's text and the collections' names. */
async function readNames(page: Page) {
    return {
        tabs: (await getHeaderTabs(page)).map((t) => t.label),
        heading: await getCollectionHeading(page),
        breadcrumbs: (await getBreadcrumbs(page)).map((c) => c.label),
        // A row of a collection whose layout is all-books holds its books in a row of the same
        // name, so each heading counts once.
        rows: [...new Set((await getBookRows(page)).map((r) => r.heading))],
        cards: (await getCollectionCards(page)).map((c) => c.label),
    };
}

test.describe("in a browser whose language is French", () => {
    test.use({ locale: "fr-FR" });

    test("the site shows its text and the collections' names in French where it has them, and in English otherwise", async ({
        page,
        fakeLibrary,
    }) => {
        declareLibrary(fakeLibrary);
        await openCollectionPage(page, "reading-room");

        // Each row and card of collections fills in as its own query comes back.
        await expect
            .poll(() => readNames(page))
            .toEqual({
                tabs: ["Lire", "Ressources", "About"],
                heading: "Salle de lecture",
                breadcrumbs: ["Home", "Salle de lecture"],
                rows: ["Nouveautés", "Featured"],
                cards: ["Santé", "Math"],
            });
    });
});

test.describe(
    "in a browser whose language the site has no translation for",
    () => {
        test.use({ locale: "sw-KE" });

        test("the site shows its text and the collections' names in English", async ({
            page,
            fakeLibrary,
        }) => {
            declareLibrary(fakeLibrary);
            await openCollectionPage(page, "reading-room");

            // Each row and card of collections fills in as its own query comes back.
            await expect
                .poll(() => readNames(page))
                .toEqual({
                    tabs: ["Read", "Resources", "About"],
                    heading: "Reading Room",
                    breadcrumbs: ["Home", "Reading Room"],
                    rows: ["New Arrivals", "Featured"],
                    cards: ["Health", "Math"],
                });
        });
    }
);
