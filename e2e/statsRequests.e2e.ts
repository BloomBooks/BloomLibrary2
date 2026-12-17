import { expect, test } from "./fixtures";
import {
    fakeBook,
    fakeBookReadingStats,
    fakeCityReads,
    fakeCollection,
    fakeDailyReaderSessions,
    fakeLanguage,
} from "./fakeLibrary/data";
import type { FakeLibrary } from "./fakeLibrary/fakeLibrary";
import {
    chooseReaderSessionsGrouping,
    chooseStatsScreen,
    chooseStatsStartDay,
    expectStatsScreenToShow,
    getChosenStatsScreen,
    getStatsScreenBackground,
    goBackInStatsPage,
    holdStatsAnswers,
    isDateRangePickerOpen,
    openStatsPage,
    startOpeningStatsPage,
    waitForBookCountQuery,
    waitForStatsShown,
    watchStatsRequests,
} from "./helpers/statsPage";

// How often a collection's statistics page (CollectionStatsPage.tsx) asks the Bloom API for reading
// statistics (BL-17534). Each question can take the server a minute or more, so the page asks each
// one once per page load: coming back to a screen, another screen that needs the same statistics,
// or an option that the page works out by itself, asks nothing new. A new date range is a new
// question. Every test runs on the fake library.

const kUrlKey = "reading-test";
const kShelfTag = `bookshelf:${kUrlKey}`;

/** Put a collection with a book, and reading statistics for each screen, in the library. */
function addCollectionWithStats(fakeLibrary: FakeLibrary) {
    const english = fakeLanguage("en", "English");
    const book = fakeBook({
        title: "Cat",
        languages: [english],
        tags: [kShelfTag],
    });
    fakeLibrary.add({
        collections: [
            fakeCollection({
                urlKey: kUrlKey,
                label: "Reading Test",
                layout: "all-books",
                filter: { tag: kShelfTag },
            }),
        ],
        books: [book],
        readingStats: {
            overview: [{ bookcount: "1", readsbloomreadercount: "12" }],
            "per-book": [fakeBookReadingStats(book)],
            "per-day": [
                fakeDailyReaderSessions("2025-03-03", 4),
                fakeDailyReaderSessions("2025-03-12", 7),
            ],
            locations: [
                fakeCityReads("Nairobi", "Kenya", "KE", 9),
                fakeCityReads("Lae", "Papua New Guinea", "PG", 3),
            ],
        },
    });
}

test("coming back to a stats screen, or opening another that needs the same statistics, asks the server nothing new", async ({
    page,
    fakeLibrary,
}) => {
    addCollectionWithStats(fakeLibrary);
    const requests = watchStatsRequests(page);

    await openStatsPage(page, kUrlKey);
    expect(requests.filters("overview")).toHaveLength(1);

    await chooseStatsScreen(page, "Book Statistics");
    expect(requests.filters("per-book")).toHaveLength(1);

    // Comprehension Questions shows the same per-book statistics.
    await chooseStatsScreen(page, "Comprehension Questions");
    await chooseStatsScreen(page, "Overview");

    expect(requests.filters("per-book")).toHaveLength(1);
    expect(requests.filters("overview")).toHaveLength(1);
});

// Each screen with something that it draws from the statistics that addCollectionWithStats declares.
for (const [screen, drawn] of [
    // The label of the one bar, for the month of the two days that have sessions.
    ["Bloom Reader Sessions", "Mar 2025"],
    ["Book Statistics", "Cat"],
    ["Comprehension Questions", "Cat"],
    ["Locations: City Table", "Nairobi"],
    // The top of the map's legend, which runs up to the 9 reads in Kenya.
    ["Locations: Country Map", "7 - 9"],
    ["Locations: Country Table", "Papua New Guinea"],
]) {
    test(`the ${screen} screen, chosen from the Overview, shows its statistics`, async ({
        page,
        fakeLibrary,
    }) => {
        addCollectionWithStats(fakeLibrary);
        await openStatsPage(page, kUrlKey);

        await chooseStatsScreen(page, screen);

        expect(await getChosenStatsScreen(page)).toBe(screen);
        await expectStatsScreenToShow(page, drawn);
    });
}

test("the browser's Back button goes back to the screen shown before", async ({
    page,
    fakeLibrary,
}) => {
    addCollectionWithStats(fakeLibrary);
    await openStatsPage(page, kUrlKey);
    await chooseStatsScreen(page, "Book Statistics");

    await goBackInStatsPage(page);

    expect(await getChosenStatsScreen(page)).toBe("Overview");
});

test("an address that names no screen of the stats page shows the Overview", async ({
    page,
    fakeLibrary,
}) => {
    addCollectionWithStats(fakeLibrary);

    await openStatsPage(page, kUrlKey, "noSuchScreen");

    expect(await getChosenStatsScreen(page)).toBe("Overview");
});

test("a screen chosen after the Overview does not keep the Overview's gray background", async ({
    page,
    fakeLibrary,
}) => {
    addCollectionWithStats(fakeLibrary);
    await openStatsPage(page, kUrlKey);
    const overviewBackground = await getStatsScreenBackground(page);

    await chooseStatsScreen(page, "Book Statistics");

    const white = "rgb(255, 255, 255)";
    expect(overviewBackground).not.toBe(white);
    expect(await getStatsScreenBackground(page)).toBe(white);
});

test("grouping the Bloom Reader sessions by week regroups them without asking the server again", async ({
    page,
    fakeLibrary,
}) => {
    addCollectionWithStats(fakeLibrary);
    const requests = watchStatsRequests(page);

    await openStatsPage(page, kUrlKey, "bloomReaderSessions");
    expect(requests.filters("per-day")).toHaveLength(1);

    await chooseReaderSessionsGrouping(page, "By Week");
    await chooseReaderSessionsGrouping(page, "By Month");

    expect(requests.filters("per-day")).toHaveLength(1);
});

test("choosing another date range asks the server for that range", async ({
    page,
    fakeLibrary,
}) => {
    addCollectionWithStats(fakeLibrary);
    const requests = watchStatsRequests(page);

    await openStatsPage(page, kUrlKey);
    expect(requests.filters("overview")).toHaveLength(1);
    expect(requests.filters("overview")[0].fromDate).toBeUndefined();

    // The start calendar shows February 2010 when no start is set.
    await chooseStatsStartDay(page, 15);

    await expect.poll(() => requests.filters("overview")).toHaveLength(2);
    expect(requests.filters("overview")[1].fromDate).toBe("2010-02-15");
});

test("choosing another screen keeps the date range", async ({
    page,
    fakeLibrary,
}) => {
    addCollectionWithStats(fakeLibrary);
    const requests = watchStatsRequests(page);
    await openStatsPage(page, kUrlKey);
    // The start calendar shows February 2010 when no start is set.
    await chooseStatsStartDay(page, 15);

    await chooseStatsScreen(page, "Book Statistics");

    expect(new URL(page.url()).searchParams.get("start")).toBe("2010-2-15");
    expect(requests.filters("per-book")).toHaveLength(1);
    expect(requests.filters("per-book")[0].fromDate).toBe("2010-02-15");
});

test("choosing the first day of the date range leaves the date range picker open, to choose the last day", async ({
    page,
    fakeLibrary,
}) => {
    addCollectionWithStats(fakeLibrary);
    await openStatsPage(page, kUrlKey);

    // The new range goes into the page's address, which must not rebuild the page and its picker.
    await chooseStatsStartDay(page, 15);

    expect(await isDateRangePickerOpen(page)).toBe(true);
});

test("the Overview asks for its book count without waiting for the statistics", async ({
    page,
    fakeLibrary,
}) => {
    addCollectionWithStats(fakeLibrary);
    const releaseStats = await holdStatsAnswers(page);

    // Listen before opening the page, so that a query sent while the page loads is not missed.
    const bookCountQuery = waitForBookCountQuery(page);
    await startOpeningStatsPage(page, kUrlKey);
    // The statistics are held back, so this query can only come while the page waits for them.
    await bookCountQuery;

    releaseStats();
    await waitForStatsShown(page);
});
