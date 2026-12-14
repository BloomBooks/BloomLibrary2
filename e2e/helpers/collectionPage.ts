import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

// A collection's page (`/<urlKey>`, CollectionPage.tsx): a banner with the collection's name, then
// its books, in rows or as cards depending on the collection's layout (CollectionLayout.tsx).
//
// What these read:
// - a row of books (BookGroup in ByLanguageGroups, BookCardGroup elsewhere) is an `li` with
//   role "region", named by its heading. A by-language row's heading is its language's name. Each
//   book in it is a link to the book's page.
// - a card that leads to another collection (CollectionCard; by-language-cards makes one per
//   language) is a link with its label in an h2 and its book count in
//   `.book-count`.
// - the banner of a by-language page says "N books in M languages".
//
// The rows and the book cards render only when they scroll into view (react-lazyload), and the
// page fills in as its queries come back. So the readers scroll everything into view first, and
// read what is there now: assert on them with `expect.poll`, which reads again until the page
// shows what the test expects.

/** One row of books on a collection page: its heading (without the book count that some rows add
 * to it), and the titles of its books in order. */
export interface BookRow {
    heading: string;
    books: string[];
}

/** One card that leads to another collection: its label, and the book count it shows. */
export interface CollectionCardInfo {
    label: string;
    /** The number of books it says it has, or undefined while it is still counting. */
    bookCount: number | undefined;
}

/**
 * Open the collection page at `/<urlKey>` (urlKey may name a part of a collection, such as
 * `my-collection/:language:en`). Returns when the page shows the collection, with its breadcrumbs.
 */
export async function openCollectionPage(
    page: Page,
    urlKey: string
): Promise<void> {
    await page.goto(`/${urlKey}`);
    await waitForCollectionShown(page);
}

// A collection's page shows its breadcrumbs (Home › ...) once it has the collection; until then it
// shows an empty space.
async function waitForCollectionShown(page: Page): Promise<void> {
    await expect(
        page.getByRole("main").getByRole("link", { name: "Home", exact: true })
    ).toBeVisible();
}

/**
 * Scroll every row and card that has not rendered yet into view, so that it renders. Fails if one
 * stays unrendered.
 */
async function revealLazyContent(page: Page): Promise<void> {
    // BookGroup's own placeholder, and react-lazyload's default one around a book card. A row
    // that renders can bring placeholders of its own for its book cards, so the helper waits for
    // each placeholder it scrolled to to go, rather than for the number of them to fall.
    const kPlaceholders = "li.placeholder, .lazyload-placeholder";
    for (let attempt = 0; attempt < 500; attempt++) {
        const placeholder = await page.$(kPlaceholders);
        if (!placeholder) return;
        try {
            await placeholder.scrollIntoViewIfNeeded();
            await expect
                .poll(() => placeholder.evaluate((el) => el.isConnected), {
                    message:
                        "a row or book card that scrolled into view did not render",
                })
                .toBe(false);
        } finally {
            await placeholder.dispose();
        }
    }
    throw new Error(
        `${await page
            .locator(kPlaceholders)
            .count()} rows or book cards never rendered after scrolling to them.`
    );
}

/** Every row of books on the page, top to bottom. */
export async function getBookRows(page: Page): Promise<BookRow[]> {
    await revealLazyContent(page);
    return page.locator("li[role='region']").evaluateAll((rows) =>
        rows.map((row) => ({
            // The row's name; its h1 can also hold a book count.
            heading: (row.getAttribute("aria-label") ?? "").trim(),
            books: Array.from(row.querySelectorAll("a[href*='/book/']")).map(
                (card) =>
                    // A book card holds its thumbnail, its level bar (a div), its title (a div), and
                    // then its languages and features.
                    (
                        card.querySelector(":scope > img + div + div")
                            ?.textContent ?? ""
                    ).trim()
            ),
        }))
    );
}

/** The titles of every book on the page, top to bottom, whatever row each is in. */
export async function getAllBookTitles(page: Page): Promise<string[]> {
    return (await getBookRows(page)).flatMap((row) => row.books);
}

/**
 * The numbers in the banner's "N books in M languages", which a by-language page shows; undefined
 * until it shows them.
 */
export async function getBooksAndLanguagesCount(
    page: Page
): Promise<{ books: number; languages: number } | undefined> {
    // The line is a text node in the banner's block, beside the banner's heading.
    const pattern = /([\d,]+) books in ([\d,]+) languages/;
    const block = page.getByText(pattern);
    if ((await block.count()) === 0) return undefined;
    const [, books, languages] = pattern.exec(await block.first().innerText())!;
    return {
        books: Number(books.replace(/,/g, "")),
        languages: Number(languages.replace(/,/g, "")),
    };
}

// A card that leads to another collection: a link that shows a book count.
const kCollectionCardSelector = "a:has(.book-count)";

/** The cards on the page that lead to other collections (a by-language-cards page's languages). */
export async function getCollectionCards(
    page: Page
): Promise<CollectionCardInfo[]> {
    await revealLazyContent(page);
    return page.locator(kCollectionCardSelector).evaluateAll((cards) =>
        cards.map((card) => {
            const count = /^([\d,]+) books?/.exec(
                (card.querySelector(".book-count")?.textContent ?? "").trim()
            );
            return {
                label: (card.querySelector("h2")?.textContent ?? "").trim(),
                bookCount: count
                    ? Number(count[1].replace(/,/g, ""))
                    : undefined,
            };
        })
    );
}

/**
 * Click the card labelled `label` that leads to another collection, such as a language's card on
 * a by-language-cards page. Returns when that collection's page shows it. Fails naming the cards
 * there are.
 */
export async function openCollectionCard(
    page: Page,
    label: string
): Promise<void> {
    const card = page.locator(kCollectionCardSelector).filter({
        has: page.getByRole("heading", { level: 2, name: label, exact: true }),
    });
    if ((await card.count()) === 0) {
        const labels = (await getCollectionCards(page)).map((c) => c.label);
        throw new Error(
            `The page has no card labelled "${label}". Its cards: ${
                labels.map((l) => `"${l}"`).join(", ") || "none"
            }`
        );
    }
    const target = new URL(
        (await card.first().getAttribute("href")) ?? "",
        page.url()
    ).href;
    await card.first().click();
    await page.waitForURL(target);
    await waitForCollectionShown(page);
}
