import { expect } from "@playwright/test";
import type { Locator, Page, Request, Route } from "@playwright/test";

// The grid pages (/grid/books and the like): a DevExpress table with a header row, a filter row
// and one row per book of the current page of results.

/** One book as the parse server sends it to the grid. */
export interface IParseBook {
    objectId: string;
    title: string;
    tags?: string[];
}

function isGridBooksQuery(request: Request): boolean {
    if (
        request.method() !== "POST" ||
        !new URL(request.url()).pathname.endsWith("/parse/classes/books")
    )
        return false;
    // The grid's query is a POST that the parse server treats as a GET (its body says so), since
    // its "where" is too long for an address. It asks for one page of books (a limit above 0)
    // with count, so that it can show "N Matching Books". The query for the count alone has
    // a limit of 0.
    const body = request.postDataJSON();
    return body?._method === "GET" && body.count === 1 && body.limit > 0;
}

/**
 * Wait for the grid's next query of the parse server, run `action` (which should make the grid
 * query), and return the books of that page in the order the server sent them.
 */
export async function withGridQuery(
    page: Page,
    action: () => Promise<unknown>
): Promise<IParseBook[]> {
    const responsePromise = page.waitForResponse(
        (r) => isGridBooksQuery(r.request()) && r.ok()
    );
    await action();
    const body = await (await responsePromise).json();
    return body.results as IParseBook[];
}

/**
 * In the grid's next page of books from the parse server, give the first books the tags in
 * `tagsOfFirstBooks`, one list per book, in place of the ones dev.bloomlibrary.org holds. Later
 * pages come from the server unchanged. Nothing is written to the server.
 *
 * This lets a test check what the grid shows for books with tags that it cannot count on finding
 * among dev's books.
 */
export async function giveNextGridPageTags(
    page: Page,
    tagsOfFirstBooks: string[][]
): Promise<void> {
    const matcher = (url: URL) => url.pathname.endsWith("/parse/classes/books");
    const handler = async (route: Route) => {
        // The count-only query goes to the same address; only the page of books is changed.
        if (!isGridBooksQuery(route.request())) return route.fallback();
        const response = await route.fetch();
        const body = await response.json();
        const books: IParseBook[] = body.results ?? [];
        books
            .slice(0, tagsOfFirstBooks.length)
            .forEach((book, i) => (book.tags = tagsOfFirstBooks[i]));
        await route.fulfill({ response, json: body });
        await page.unroute(matcher, handler);
    };
    await page.route(matcher, handler);
}

/** The "N Matching Books" count above the grid. */
export async function getMatchingBooksCount(page: Page): Promise<number> {
    const text = await page.getByText(/^\d+ Matching Books$/).innerText();
    return parseInt(text, 10);
}

// The grid's header has two rows: the column headings, and under them the filter row, whose
// cells hold the filters' inputs.
function headingRow(page: Page): Locator {
    return page.locator("thead tr:not(:has(input))").first();
}
function filterRow(page: Page): Locator {
    return page.locator("thead tr:has(input)").first();
}

/** The column's position among the row's cells, counting from 0. */
async function getColumnIndex(page: Page, heading: string): Promise<number> {
    const headings = (
        await headingRow(page).locator("th").allInnerTexts()
    ).map((h) => h.trim());
    const index = headings.indexOf(heading);
    if (index < 0)
        throw new Error(
            `The grid has no column "${heading}". Its columns: ${headings.join(
                ", "
            )}`
        );
    return index;
}

export async function expectColumnShown(page: Page, heading: string) {
    await expect(
        headingRow(page).getByRole("columnheader", {
            name: heading,
            exact: true,
        })
    ).toBeVisible();
}

/** One book row of the grid: the book's id, from its title's link, and one cell's text. */
export interface IGridRowValue {
    bookId: string;
    value: string;
}

/** The text of the column's cell in every book row now shown, top to bottom. */
export async function getColumnValues(
    page: Page,
    heading: string
): Promise<IGridRowValue[]> {
    const index = await getColumnIndex(page, heading);
    return page.locator("tbody tr:has(a[href*='/book/'])").evaluateAll(
        (rows, i) =>
            rows.map((row) => ({
                bookId:
                    row
                        .querySelector("a[href*='/book/']")!
                        .getAttribute("href")!
                        .match(/\/book\/([^/?#]+)/)?.[1] ?? "",
                value: (
                    row.querySelectorAll("td")[i]?.textContent ?? ""
                ).trim(),
            })),
        index
    );
}

/**
 * Choose `choice` in the column's filter, which is a drop-down list (Level, for example). "All"
 * clears the filter.
 */
export async function chooseColumnFilter(
    page: Page,
    heading: string,
    choice: string
) {
    const index = await getColumnIndex(page, heading);
    await filterRow(page).locator("th").nth(index).getByRole("button").click();
    await page
        .getByRole("listbox")
        .getByRole("option", { name: choice, exact: true })
        .click();
    await expect(page.getByRole("listbox")).toBeHidden();
}
