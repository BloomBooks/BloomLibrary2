import { expect, test } from "./fixtures";
import { signInAsTestAccount } from "./helpers/account";
import {
    chooseColumnFilter,
    expectColumnShown,
    getColumnValues,
    getMatchingBooksCount,
    giveNextGridPageTags,
    withGridQuery,
} from "./helpers/grid";
import type { IGridRowValue, IParseBook } from "./helpers/grid";

// Test case 732, "Level Column and Filter on the Grid":
// https://app.notion.com/p/Level-Column-and-Filter-on-the-Grid-3f24bb19df1281d691ebc0c9a982fa76
//
// It keeps passing as dev.bloomlibrary.org's books change:
// - For the Level column, it gives the first books of the grid's first page the kinds of level
//   that the column must tell apart, whatever dev holds, and works out what every other row
//   should show from the books that the parse server sent.
// - The Level filter is a query that the parse server runs, so it uses dev's own books: it picks a
//   level that dev has books at, and checks every book that comes back.

/** The level that a book has: the one a person assigned (a "level:" tag), else Bloom's computed one. */
function assignedOrComputedLevel(book: IParseBook): string {
    const tagValue = (name: string) =>
        book.tags
            ?.find((t) => t.startsWith(`${name}:`))
            ?.split(":")[1]
            ?.trim() ?? "";
    return tagValue("level") || tagValue("computedLevel");
}

function expectedRows(
    books: IParseBook[],
    level: (book: IParseBook) => string
): IGridRowValue[] {
    return books.map((book) => ({ bookId: book.objectId, value: level(book) }));
}

// The kinds of level a book can have, and what its Level cell shows for each.
const kLevelCases: { tags: string[]; shows: string }[] = [
    { tags: ["level:2"], shows: "2" }, // assigned
    { tags: ["computedLevel:3"], shows: "3" }, // computed only
    { tags: ["level:1", "computedLevel:4"], shows: "1" }, // assigned wins over computed
    { tags: ["topic:Health"], shows: "" }, // none
];

test("the grid's Level column shows each book's level, and its filter shows the books at one level", async ({
    page,
}) => {
    // The grid pages are for signed-in users everywhere but on localhost itself.
    await page.goto("/");
    await signInAsTestAccount(page);

    // Books that have a level, assigned or computed, show it in the column.
    await giveNextGridPageTags(
        page,
        kLevelCases.map((c) => c.tags)
    );
    const firstPage = await withGridQuery(page, () => page.goto("/grid/books"));
    await expectColumnShown(page, "Level");
    expect(firstPage.length).toBeGreaterThanOrEqual(kLevelCases.length);
    await expect
        .poll(async () =>
            (await getColumnValues(page, "Level"))
                .slice(0, kLevelCases.length)
                .map((row) => row.value)
        )
        .toEqual(kLevelCases.map((c) => c.shows));
    await expect
        .poll(() => getColumnValues(page, "Level"))
        .toEqual(expectedRows(firstPage, assignedOrComputedLevel));
    const allBooksCount = await getMatchingBooksCount(page);

    // Pick one level in the Level filter: the first that dev has any books at, trying first the
    // levels of dev's own books on the first page, past the ones whose tags the test gave.
    const levelsOnFirstPage = firstPage
        .slice(kLevelCases.length)
        .map(assignedOrComputedLevel)
        .filter((l) => l !== "");
    let level = "";
    let filteredPage: IParseBook[] = [];
    for (const choice of new Set([...levelsOnFirstPage, "1", "2", "3", "4"])) {
        filteredPage = await withGridQuery(page, () =>
            chooseColumnFilter(page, "Level", choice)
        );
        if (filteredPage.length > 0) {
            level = choice;
            break;
        }
    }
    expect(
        level,
        "dev.bloomlibrary.org has no book at any level, so the filter cannot be checked"
    ).not.toBe("");

    // The grid shows only books at that level, and every one shows that number in its Level cell.
    for (const book of filteredPage)
        expect(
            assignedOrComputedLevel(book),
            `"${book.title}" (${book.objectId}) came back for the Level ${level} filter`
        ).toBe(level);
    await expect
        .poll(() => getColumnValues(page, "Level"))
        .toEqual(expectedRows(filteredPage, () => level));
    expect(await getMatchingBooksCount(page)).toBeLessThan(allBooksCount);

    // Clearing the filter brings the full list back.
    const unfilteredPage = await withGridQuery(page, () =>
        chooseColumnFilter(page, "Level", "All")
    );
    await expect.poll(() => getMatchingBooksCount(page)).toBe(allBooksCount);
    expect(unfilteredPage.map((book) => book.objectId)).toEqual(
        firstPage.map((book) => book.objectId)
    );
    await expect
        .poll(() => getColumnValues(page, "Level"))
        .toEqual(expectedRows(unfilteredPage, assignedOrComputedLevel));
});
