import { expect, test } from "./fixtures";
import {
    fakeBook,
    fakeCollection,
    fakeLanguage,
    FakeBook,
} from "./fakeLibrary/data";
import type { FakeLibrary } from "./fakeLibrary/fakeLibrary";
import {
    getAllBookTitles,
    getBreadcrumbs,
    openBreadcrumb,
    openCollectionPage,
} from "./helpers/collectionPage";
import {
    clearSearch,
    getNoMatchMessage,
    getPagePath,
    getSearchResultCount,
    isSearchDeeperOffered,
    openSearchPage,
    searchFor,
} from "./helpers/searchPage";

// What searching from the header's search box does with the library's books (SearchBox.tsx,
// makeVirtualCollectionForSearch in Collections.tsx, constructParseBookQuery in
// LibraryQueryHooks.ts): which books a search, with or without facets, shows; what a search with
// no match says; when "Search Deeper" is offered; which searches open another page; cancelling a
// search; and a search page's breadcrumbs. Every test runs on the fake library, which runs the
// site's Parse queries on the books declared here. searchOnDev.e2e.ts checks what dev's own
// server finds.

const english = fakeLanguage("en", "English");
const french = fakeLanguage("fr", "français", { englishName: "French" });
const chinese = fakeLanguage("zh-CN", "中文", {
    englishName: "Chinese, Simplified",
});

const kShelfUrlKey = "search-test-shelf";
const kShelfLabel = "Search Test Shelf";

// Each book differs from the others in the fields that a facet searches, so that each facet finds
// its own set of them.
const bigRedDog = fakeBook({
    title: "The Big Red Dog",
    languages: [english],
    tags: ["topic:Animal Stories", "level:1", `bookshelf:${kShelfUrlKey}`],
    features: ["talkingBook", "talkingBook:en"],
    fields: {
        publisher: "Pratham Books",
        originalPublisher: "African Storybook",
        copyright: "Copyright © 2019, Pratham Books",
        license: "cc-by",
        country: "Kenya",
        brandingProjectName: "Default",
    },
});
const bigRedBall = fakeBook({
    title: "big red ball",
    languages: [french],
    tags: ["topic:Math", "level:2"],
    fields: {
        publisher: "SIL",
        originalPublisher: "Pratham Books",
        copyright: "Copyright © 2020, SIL",
        license: "cc-by-nc",
        country: "Papua New Guinea",
        brandingProjectName: "PNG-RISE",
    },
});
const redBigDog = fakeBook({
    title: "Red Big Dog",
    languages: [english],
    tags: ["topic:Math", "level:2"],
    features: ["blind"],
    fields: {
        publisher: "Room to Read",
        copyright: "Copyright © 2018, Room to Read",
        license: "cc-by-sa",
        country: "Kenya",
        brandingProjectName: "Default",
    },
});
const dogDay = fakeBook({
    title: "A Dog Day",
    languages: [chinese],
    tags: ["topic:Animal Stories", "computedLevel:3"],
    fields: {
        publisher: "Room to Read",
        copyright: "Copyright © 2021, Room to Read",
        license: "cc-by-sa",
        country: "China",
        brandingProjectName: "Default",
    },
});

// Each of these matches one facet of a search that pairs two, so that a search that dropped the
// other facet would show it: a book of the topic Math at another level than 2, and a Kenyan book at
// level 2 whose title lacks "red".
const countingGoats = fakeBook({
    title: "Counting Goats",
    languages: [english],
    tags: ["topic:Math", "level:1"],
    fields: { license: "cc0" },
});
const sleepyCat = fakeBook({
    title: "Sleepy Cat",
    languages: [english],
    tags: ["topic:Animal Stories", "level:2"],
    fields: { country: "Kenya", license: "cc0" },
});

function declareLibrary(fakeLibrary: FakeLibrary) {
    fakeLibrary.add({
        collections: [
            // The whole library, which a search searches in, and the template of a language's page.
            fakeCollection({
                urlKey: "root.read",
                label: "Read",
                layout: "by-level",
            }),
            fakeCollection({
                urlKey: "[Template Language Collection]",
                label: "$1",
                layout: "by-level",
            }),
            fakeCollection({
                urlKey: kShelfUrlKey,
                label: kShelfLabel,
                layout: "by-level",
                filter: { tag: `bookshelf:${kShelfUrlKey}` },
            }),
            fakeCollection({
                urlKey: "talking-books",
                label: "Talking Books",
                layout: "all-books",
                filter: { feature: "talkingBook" },
            }),
            fakeCollection({
                urlKey: "covid19",
                label: "COVID-19 Books",
                layout: "all-books",
                filter: { tag: "bookshelf:covid19" },
            }),
        ],
        books: [
            bigRedDog,
            bigRedBall,
            redBigDog,
            dogDay,
            countingGoats,
            sleepyCat,
        ],
    });
}

function titlesOf(books: FakeBook[]): string[] {
    return books.map((b) => b.title).sort();
}

async function sortedTitlesShown(
    page: Parameters<typeof getAllBookTitles>[0]
): Promise<string[]> {
    return (await getAllBookTitles(page)).sort();
}

test.beforeEach(async ({ page, fakeLibrary }) => {
    declareLibrary(fakeLibrary);
    await page.goto("/");
});

test("a search shows the books whose titles hold its words, in that order, whatever their case", async ({
    page,
}) => {
    await searchFor(page, "BIG red");

    await expect
        .poll(() => sortedTitlesShown(page))
        .toEqual(titlesOf([bigRedDog, bigRedBall]));
    expect(await getSearchResultCount(page)).toBe(2);
    expect(getPagePath(page)).toBe("/:search:BIG red");
});

test("a search that matches no title says that nothing matched", async ({
    page,
}) => {
    await searchFor(page, "purple elephant");

    expect(await getNoMatchMessage(page)).toBe(
        "We didn't find an exact match in a title for purple elephant. Click Search Deeper to search in other fields and with looser matching."
    );
    expect(await getAllBookTitles(page)).toEqual([]);
    expect(await getSearchResultCount(page)).toBe(0);
});

test("Search Deeper is offered after a plain search, whether or not it found books", async ({
    page,
}) => {
    await searchFor(page, "big red");
    expect(await isSearchDeeperOffered(page)).toBe(true);

    await searchFor(page, "purple elephant");
    expect(await isSearchDeeperOffered(page)).toBe(true);
});

// BL-17626: the search page reads the search from its address without decoding it, so it finds no
// facet in "level%3A2" and offers Search Deeper after a search with facets too.
test.fixme(
    "Search Deeper is not offered after a search with facets",
    async ({ page }) => {
        await searchFor(page, "level:2");
        await expect.poll(() => sortedTitlesShown(page)).not.toEqual([]);
        expect(await isSearchDeeperOffered(page)).toBe(false);
    }
);

// Each facet, and the books that it should find. A facet's value matches part of the field, in
// any case, except license's, which must match the whole license. A search that a fault keeps
// from working names its card.
const kFacetSearches: {
    search: string;
    finds: FakeBook[];
    fault?: string;
}[] = [
    { search: "title:Dog", finds: [bigRedDog, redBigDog, dogDay] },
    { search: "level:2", finds: [bigRedBall, redBigDog, sleepyCat] },
    // A book with no level of its own is found by the level that Bloom computed for it.
    { search: "level:3", finds: [dogDay] },
    { search: "feature:talkingBook", finds: [bigRedDog] },
    { search: "language:fr", finds: [bigRedBall] },
    { search: "publisher:pratham", finds: [bigRedDog] },
    { search: "originalPublisher:pratham", finds: [bigRedBall] },
    { search: "copyright:room", finds: [redBigDog, dogDay] },
    { search: "license:cc-by", finds: [bigRedDog] },
    { search: "country:kenya", finds: [bigRedDog, redBigDog, sleepyCat] },
    { search: "branding:PNG", finds: [bigRedBall] },
    { search: "level:2 topic:Math", finds: [bigRedBall, redBigDog] },
    { search: "country:kenya title:red", finds: [bigRedDog, redBigDog] },
    // A topic alone is taken as a search of titles for the word "topic".
    {
        search: "topic:Math",
        finds: [bigRedBall, redBigDog, countingGoats],
        fault: "BL-17624",
    },
    // The quotes reach the page's address as `/"`, so the search splits there.
    {
        search: 'title:"big red"',
        finds: [bigRedDog, bigRedBall],
        fault: "BL-17625",
    },
    {
        search: 'copyright:"Room to Read"',
        finds: [redBigDog, dogDay],
        fault: "BL-17625",
    },
];

for (const { search, finds, fault } of kFacetSearches) {
    const title = `a search for ${search} shows the books that match it${
        fault ? ` (${fault})` : ""
    }`;
    (fault ? test.fixme : test)(title, async ({ page }) => {
        await searchFor(page, search);

        await expect
            .poll(() => sortedTitlesShown(page))
            .toEqual(titlesOf(finds));
    });
}

// A search that names a language, in itself or in English, opens that language's page, as does
// "Chinese" for Chinese, Simplified; one that names a feature, or a special word such as "covid",
// opens its collection.
const kSearchesThatOpenAPage: { search: string; path: string }[] = [
    { search: "French", path: "/language:fr" },
    { search: "Français", path: "/language:fr" },
    { search: "chinese", path: "/language:zh-CN" },
    { search: "Talking Book", path: "/talking-books" },
    { search: "covid", path: "/covid19" },
];

for (const { search, path } of kSearchesThatOpenAPage) {
    test(`a search for "${search}" opens ${path}`, async ({ page }) => {
        await searchFor(page, search);

        expect(getPagePath(page)).toBe(path);
    });
}

test("the language's page that a search opens lists the books in that language", async ({
    page,
}) => {
    await searchFor(page, "French");

    await expect
        .poll(() => sortedTitlesShown(page))
        .toEqual(titlesOf([bigRedBall]));
});

test("emptying the search box and pressing Enter goes back to where the search started", async ({
    page,
}) => {
    await searchFor(page, "big red");
    await clearSearch(page);
    expect(getPagePath(page)).toBe("/");

    await openSearchPage(page, `/${kShelfUrlKey}/:search:big red`);
    await clearSearch(page);
    expect(getPagePath(page)).toBe(`/${kShelfUrlKey}`);
});

test("a search within a collection shows only that collection's matching books", async ({
    page,
}) => {
    await openSearchPage(page, `/${kShelfUrlKey}/:search:big red`);

    await expect
        .poll(() => sortedTitlesShown(page))
        .toEqual(titlesOf([bigRedDog]));
});

test("a search page's breadcrumbs show the collection searched in and the search, and lead back", async ({
    page,
}) => {
    await openSearchPage(page, `/${kShelfUrlKey}/:search:big red`);
    expect(await getBreadcrumbs(page)).toEqual([
        { label: "Home", isLink: true },
        { label: kShelfLabel, isLink: true },
        { label: "Books with a strong match to big red", isLink: false },
    ]);

    await openBreadcrumb(page, kShelfLabel);
    expect(getPagePath(page)).toBe(`/${kShelfUrlKey}`);

    await openSearchPage(page, `/${kShelfUrlKey}/:search:big red`);
    await openBreadcrumb(page, "Home");
    expect(getPagePath(page)).toBe("/");

    await searchFor(page, "level:2");
    expect(await getBreadcrumbs(page)).toEqual([
        { label: "Home", isLink: true },
        { label: "Books matching level:2", isLink: false },
    ]);
});
