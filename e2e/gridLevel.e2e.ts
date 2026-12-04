import { expect, test } from "./fixtures";
import {
    signInAsTestAccount,
    skipIfNoTestAccountPassword,
} from "./helpers/account";
import {
    chooseColumnFilter,
    expectColumnShown,
    getColumnValues,
    getMatchingBooksCount,
    withGridQuery,
} from "./helpers/grid";
import type { IGridRowValue, IParseBook } from "./helpers/grid";

// Test case 732, "Level Column and Filter on the Grid":
// https://app.notion.com/p/Level-Column-and-Filter-on-the-Grid-3f24bb19df1281d691ebc0c9a982fa76
//
// It reads whatever books dev.bloomlibrary.org holds, and works out what each row should show from
// the books that the parse server sent, so that it keeps passing as dev's books change.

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

test("the grid's Level column shows each book's level, and its filter shows the books at one level", async ({
    page,
}) => {
    skipIfNoTestAccountPassword();
    // The grid pages are for signed-in users everywhere but on localhost itself.
    await page.goto("/");
    await signInAsTestAccount(page);

    const firstPage = await withGridQuery(page, () => page.goto("/grid/books"));
    await expectColumnShown(page, "Level");
    expect(firstPage.length).toBeGreaterThan(0);

    // Books that have a level, assigned or computed, show it in the column.
    const allBooksRows = expectedRows(firstPage, assignedOrComputedLevel);
    await expect
        .poll(() => getColumnValues(page, "Level"))
        .toEqual(allBooksRows);
    const allBooksCount = await getMatchingBooksCount(page);

    // Pick a level that a book on this page has, so that the filter is sure to find some.
    const level = allBooksRows.find((row) => row.value !== "")?.value;
    expect(
        level,
        "No book on the grid's first page has a level, so the filter cannot be checked"
    ).toBeTruthy();

    const filteredPage = await withGridQuery(page, () =>
        chooseColumnFilter(page, "Level", level!)
    );
    // The grid shows only books at that level, and every one shows that number in its Level cell.
    expect(filteredPage.length).toBeGreaterThan(0);
    for (const book of filteredPage)
        expect(
            assignedOrComputedLevel(book),
            `"${book.title}" (${book.objectId}) came back for the Level ${level} filter`
        ).toBe(level);
    await expect
        .poll(() => getColumnValues(page, "Level"))
        .toEqual(expectedRows(filteredPage, () => level!));
    expect(await getMatchingBooksCount(page)).toBeLessThan(allBooksCount);

    // Clearing the filter brings the full list back.
    await withGridQuery(page, () => chooseColumnFilter(page, "Level", "All"));
    await expect.poll(() => getMatchingBooksCount(page)).toBe(allBooksCount);
    await expect
        .poll(() => getColumnValues(page, "Level"))
        .toEqual(allBooksRows);
});
