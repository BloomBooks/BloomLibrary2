import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

// Finding a book on dev.bloomlibrary.org, and giving the site a book with the data that a test
// needs.

/**
 * Search the library for `searchText` from the header's search box, and return the id of the
 * first book that the results show, from its link. Use it when any book will do, so that a test
 * does not depend on which books dev.bloomlibrary.org holds.
 */
export async function findFirstSearchResult(
    page: Page,
    searchText: string
): Promise<string> {
    return (await findSearchResults(page, searchText, 1))[0];
}

/**
 * Search the library for `searchText` from the header's search box, as findFirstSearchResult
 * does, and return the ids of the first `count` books that the results show, in their order.
 * The search text may hold the site's facets, such as `feature:widget`. Fails when the results
 * show fewer books than that.
 */
export async function findSearchResults(
    page: Page,
    searchText: string,
    count: number
): Promise<string[]> {
    await page.goto("/");
    const searchBox = page.getByRole("textbox", { name: "search for books" });
    await searchBox.fill(searchText);
    await searchBox.press("Enter");
    const bookLinks = page.locator("a[href*='/book/']");
    let bookIds: string[] = [];
    // The results fill in as the search's query comes back.
    await expect
        .poll(
            async () => {
                const hrefs = await bookLinks.evaluateAll((links) =>
                    links.map((link) => link.getAttribute("href") ?? "")
                );
                bookIds = [
                    ...new Set(
                        hrefs.map(
                            (href) => href.match(/\/book\/([^/?#]+)/)?.[1] ?? ""
                        )
                    ),
                ].filter((id) => id);
                return bookIds.length;
            },
            {
                message: `Searching dev.bloomlibrary.org for "${searchText}" should show at least ${count} books`,
                timeout: 30_000,
            }
        )
        .toBeGreaterThanOrEqual(count);
    return bookIds.slice(0, count);
}

/**
 * From now on, whenever the page asks the parse server for the book `bookId` by its id (as the
 * book's own page does), give it the title `title` in place of the one dev.bloomlibrary.org
 * holds, in `title` and in every language of `allTitles`. Nothing is written to the server.
 *
 * This lets a test check what the site does with a title that it cannot count on finding among
 * dev's books, such as one with line breaks in it.
 */
export async function giveBookTitle(
    page: Page,
    bookId: string,
    title: string
): Promise<void> {
    await page.route(
        (url) =>
            url.pathname.endsWith("/parse/classes/books") &&
            (url.searchParams.get("where") ?? "").includes(bookId),
        async (route) => {
            const response = await route.fetch();
            const body = await response.json();
            for (const book of body.results ?? []) {
                if (book.objectId !== bookId) continue;
                book.title = title;
                if (book.allTitles) {
                    // The parse server holds allTitles as a JSON string, language tag to title.
                    const allTitles: Record<string, string> = JSON.parse(
                        book.allTitles
                    );
                    for (const lang of Object.keys(allTitles))
                        allTitles[lang] = title;
                    book.allTitles = JSON.stringify(allTitles);
                }
            }
            await route.fulfill({ response, json: body });
        }
    );
}

/** The book's title as its page's heading shows it, without the edition line that may follow it. */
export async function getBookPageTitle(page: Page): Promise<string> {
    const heading = page.locator("h1").first();
    await expect(heading).toBeVisible({ timeout: 30_000 });
    return heading.evaluate((h1) =>
        Array.from(h1.childNodes)
            .filter((n) => n.nodeType === Node.TEXT_NODE)
            .map((n) => n.textContent ?? "")
            .join("")
    );
}
