import { expect } from "@playwright/test";
import type { Page, Request } from "@playwright/test";

// Searching the library from the header's search box (SearchBox.tsx), and the page of results
// that a search opens (CollectionSubsetPage.tsx): its breadcrumbs end with the search ("Books with
// a strong match to …" for a plain search, "Books with a loose match to …" after Search Deeper,
// "Books matching …" for a search with facets), then the number of books or, when nothing matched,
// a message that says so, then the books in rows. Read the books with getAllBookTitles and
// getAllBookIds in collectionPage.ts.
//
// The search box searches the whole library, whatever page it is on (except the grid's, the bulk
// edit's and the resources' pages, which keep their own). A search that names a language, a
// feature or a special word such as "covid" opens that page instead of a list of books.

/** The header's search box. */
function searchBox(page: Page) {
    return page.getByRole("textbox", { name: "search for books" });
}

/** The line that a search page shows once it knows its result: "N books", or the message that
 * nothing matched. */
const kSearchResultLine = /^[\d,]+ books?$|^We didn't find an exact match/;

/**
 * Type `text` in the header's search box, replacing what is there, and press Enter, as a person
 * does. Returns when the page that the search leads to has loaded: for a list of books, when the
 * page says how many books matched or that none did; for a page that the search opens instead
 * (a language's, a feature's), when the address has changed and the page shows its breadcrumbs.
 */
export async function searchFor(page: Page, text: string): Promise<void> {
    const addressBefore = page.url();
    const box = searchBox(page);
    await box.fill(text);
    await box.press("Enter");
    await expect
        .poll(() => page.url(), {
            message: `Searching for "${text}" should open another page than ${addressBefore}`,
        })
        .not.toBe(addressBefore);
    if (isSearchPageAddress(page.url())) await waitForSearchResult(page);
    else
        await expect(
            page
                .getByRole("main")
                .getByRole("link", { name: "Home", exact: true })
        ).toBeVisible();
}

/**
 * Open the search page at `address` (such as `/:search:dog`, or `/my-collection/:search:dog` for a
 * search within a collection, which only an address can ask for). Returns when the page says how
 * many books matched or that none did.
 */
export async function openSearchPage(
    page: Page,
    address: string
): Promise<void> {
    await page.goto(address);
    await waitForSearchResult(page);
}

/**
 * Empty the header's search box and press Enter, as a person does to cancel a search. Returns when
 * the address no longer holds a search.
 */
export async function clearSearch(page: Page): Promise<void> {
    const box = searchBox(page);
    await box.fill("");
    await box.press("Enter");
    await expect
        .poll(() => isSearchPageAddress(page.url()), {
            message:
                "Pressing Enter in an empty search box should leave the search page",
        })
        .toBe(false);
}

/** What the header's search box holds. */
export async function getSearchBoxText(page: Page): Promise<string> {
    return searchBox(page).inputValue();
}

/** The path of the page's address, decoded, such as `/:search:big red` or `/language:fr`. */
export function getPagePath(page: Page): string {
    return decodeURIComponent(new URL(page.url()).pathname);
}

/** The message that a search page shows when no book matched, or undefined when it shows none. */
export async function getNoMatchMessage(
    page: Page
): Promise<string | undefined> {
    const message = page.getByText(/^We didn't find an exact match/);
    if ((await message.count()) === 0) return undefined;
    return (await message.innerText()).trim();
}

/** The number of books that a search page says matched; 0 when it says that none did. */
export async function getSearchResultCount(page: Page): Promise<number> {
    const line = (
        await page.getByText(kSearchResultLine).first().innerText()
    ).trim();
    const count = /^([\d,]+) books?$/.exec(line);
    return count ? Number(count[1].replace(/,/g, "")) : 0;
}

/** Whether the search page offers its "Search Deeper" button. */
export async function isSearchDeeperOffered(page: Page): Promise<boolean> {
    return page.getByRole("button", { name: "Search Deeper" }).isVisible();
}

/**
 * Press the search page's "Search Deeper" button, which searches the words in every field that the
 * library's search indexes. Returns when the deeper search's page says how many books matched.
 * Fails, naming the page's buttons, when the page does not offer it.
 */
export async function searchDeeper(page: Page): Promise<void> {
    const button = page.getByRole("button", { name: "Search Deeper" });
    if (!(await button.isVisible())) {
        const buttons = await page
            .getByRole("main")
            .getByRole("button")
            .allInnerTexts();
        throw new Error(
            `The search page offers no "Search Deeper" button; its buttons are: ${buttons.join(
                ", "
            )}`
        );
    }
    await button.click();
    await expect
        .poll(() => getPagePath(page), {
            message: "Search Deeper should open the deeper search's page",
        })
        .toContain(":search:deeper:");
    await waitForSearchResult(page);
}

function isSearchPageAddress(address: string): boolean {
    return new URL(address).pathname.includes("/:search:");
}

// The search page first shows nothing, then its breadcrumbs, then the number of books (or the
// message that none matched) once the count query comes back.
async function waitForSearchResult(page: Page): Promise<void> {
    await expect(
        page.getByRole("main").getByText(kSearchResultLine).first(),
        `The search page at ${getPagePath(
            page
        )} should say how many books matched`
    ).toBeVisible({ timeout: 30_000 });
}

/** The books that a search page's queries brought from the parse server, as the server sent them. */
export interface SearchAnswers {
    /** The ids of every book in every answer so far, each once. */
    bookIds(): string[];
}

/**
 * From now on, keep the ids of the books in every answer that the parse server sends to a query
 * that a search page asks: one that the page sends while its address holds a search. A page that
 * the search replaced sends no more queries, so its books are not counted. Call it before the
 * search, and read it after reading the page's books (getAllBookIds), since each row asks for its
 * books only when it scrolls into view.
 */
export function watchSearchAnswers(page: Page): SearchAnswers {
    const ids = new Set<string>();
    // The queries sent while the address held a search; an answer that comes later to a query of
    // the page before is left out.
    const searchQueries = new WeakSet<Request>();
    page.on("request", (request) => {
        if (
            new URL(request.url()).pathname.endsWith("/parse/classes/books") &&
            isSearchPageAddress(page.url())
        )
            searchQueries.add(request);
    });
    page.on("response", async (response) => {
        if (!searchQueries.has(response.request()) || !response.ok()) return;
        try {
            const body = await response.json();
            for (const book of body.results ?? []) ids.add(book.objectId);
        } catch {
            // The page has closed, or the answer had no body: nothing to keep.
        }
    });
    return { bookIds: () => [...ids] };
}
