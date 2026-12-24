import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

// The library as Bloom Reader shows it in "Get more books": the site's own pages under
// `/app-hosted-v1/` (AppHostedUtils.tsx), which the app opens in a WebView.
//
// - `/app-hosted-v1/langs` (AppHostedLanguageGroup.tsx) is the list of languages: "N Languages",
//   a search box, and the language cards (LanguageCard.tsx), each a link to
//   `/app-hosted-v1/language:<code>`. While the search box does not have the focus, the reader's
//   favorite languages come first under "Favorite languages", in red, and the rest under "N more
//   languages" (`#app-hosted-more-languages-container`). The page draws the first 20 of the rest at
//   once and puts an empty placeholder in place of each other one for about a second.
// - `/app-hosted-v1/language:<code>` is a language's page, a collection's page with "N books".
// - A book's page there shows the Download button (AppHostedDownloadButton.tsx), a link to the
//   file with its size under "Download", and "Details on BloomLibrary.org" at its foot.

const kSegment = "/app-hosted-v1";

/** The language code in the address of a language card, such as `fr` for `/app-hosted-v1/language:fr`. */
function codeOfLanguageLink(href: string): string {
    return /\/language:([^/?#]+)/.exec(href)?.[1] ?? href;
}

/**
 * Open the list of languages, as Bloom Reader does when the reader asks for more books. Returns
 * when the page shows how many languages it has.
 */
export async function openAppHostedLanguages(page: Page): Promise<void> {
    await page.goto(`${kSegment}/langs`);
    await expect(page.getByText(/^[\d,]+ Languages$/)).toBeVisible();
}

/** What the list of languages shows now. */
export interface AppHostedLanguages {
    /** The number in its "N Languages". */
    count: number;
    /** The codes of the cards under "Favorite languages", first to last; empty when that part is
     * hidden. */
    favorites: string[];
    /** The number in "N more languages", or undefined when that heading is hidden. */
    moreCount: number | undefined;
    /** The codes of the other cards, first to last. */
    others: string[];
}

/**
 * Read the list of languages: its count, its favorite languages and its other languages, by the
 * codes in their cards' addresses. Waits until the page has drawn every card in place of its
 * placeholder.
 */
export async function getAppHostedLanguages(
    page: Page
): Promise<AppHostedLanguages> {
    const others = page.locator("#app-hosted-more-languages-container");
    // Each child of the list is a card (a link) or a placeholder of a card not drawn yet.
    await expect
        .poll(
            () =>
                others.evaluate(
                    (list) =>
                        Array.from(list.children).filter(
                            (child) =>
                                !child.querySelector("a[href]") &&
                                child.tagName.toLowerCase() !== "a"
                        ).length
                ),
            { message: "The list of languages should draw every card" }
        )
        .toBe(0);
    const read = await page.evaluate(() => {
        const headings = Array.from(document.querySelectorAll("h3"));
        const favoritesHeading = headings.find(
            (h) => (h.textContent ?? "").trim() === "Favorite languages"
        );
        const moreHeading = headings.find((h) =>
            /^[\d,]+ more languages$/.test((h.textContent ?? "").trim())
        );
        const hrefs = (root: Element | null | undefined) =>
            Array.from(root?.querySelectorAll("a[href]") ?? []).map(
                (a) => a.getAttribute("href") ?? ""
            );
        const count = /^([\d,]+) Languages$/m.exec(document.body.innerText);
        return {
            count: count ? Number(count[1].replace(/,/g, "")) : NaN,
            favorites: hrefs(favoritesHeading?.nextElementSibling),
            moreCount: moreHeading
                ? Number((moreHeading.textContent ?? "").replace(/[^\d]/g, ""))
                : undefined,
            others: hrefs(
                document.getElementById("app-hosted-more-languages-container")
            ),
        };
    });
    return {
        ...read,
        favorites: read.favorites.map(codeOfLanguageLink),
        others: read.others.map(codeOfLanguageLink),
    };
}

/**
 * Type `text` in the search box of the list of languages, replacing what was there, as a reader
 * does to find a language. The box keeps the focus, so the favorite languages stay hidden. Returns
 * when the box holds the text.
 */
export async function typeInAppHostedLanguageSearch(
    page: Page,
    text: string
): Promise<void> {
    const box = page.getByRole("textbox");
    await box.fill("");
    await box.pressSequentially(text);
    await expect(box).toHaveValue(text);
}

/** The message that the list of languages shows when no language matches the search, if any. */
export async function getAppHostedNoLanguageMessage(
    page: Page
): Promise<string | undefined> {
    const message = page.getByText(
        /^We could not find any book with languages matching/
    );
    if ((await message.count()) === 0) return undefined;
    return (await message.innerText()).trim();
}

/**
 * Tap the card of the language whose code is `code` in the list of languages. Returns when the
 * language's page shows its book count and its first book card. Fails naming the cards that the
 * list shows when none is that language's.
 */
export async function openAppHostedLanguage(
    page: Page,
    code: string
): Promise<void> {
    const card = page
        .locator(`a[href$='${kSegment}/language:${code}']`)
        .first();
    if ((await card.count()) === 0) {
        const shown = await getAppHostedLanguages(page);
        throw new Error(
            `The list of languages has no card for "${code}". Its favorites: ${
                shown.favorites.join(", ") || "none"
            }; its other languages: ${shown.others.join(", ") || "none"}`
        );
    }
    await card.click();
    await page.waitForURL(new RegExp(`${kSegment}/language:${code}$`));
    await waitForLanguagePageCount(page);
}

/**
 * Open the page of the language whose code is `code` by its address. Returns when the page shows
 * its book count and, when that is not 0, its first book card.
 */
export async function openAppHostedLanguagePage(
    page: Page,
    code: string
): Promise<void> {
    await page.goto(`${kSegment}/language:${code}`);
    await waitForLanguagePageCount(page);
}

// The page shows its "N books" before its rows have drawn their book cards.
async function waitForLanguagePageCount(page: Page): Promise<void> {
    const count = page
        .getByRole("main")
        .getByText(/^[\d,]+ books?$/)
        .first();
    await expect(count).toBeVisible();
    if (/^0 books?$/.test((await count.innerText()).trim())) return;
    await expect(
        page.getByRole("main").locator("a[href*='/book/']").first()
    ).toBeVisible();
}

/**
 * Open a book's page as the app does from the page of the language whose code is `langCode`
 * (`/app-hosted-v1/language:<code>/book/<id>?lang=<code>`). `formats` is the `?formats=` that an
 * app may add, such as `bloomSource`. Returns when the page shows the book's title and its link
 * to Bloom Library.
 */
export async function openAppHostedBookPage(
    page: Page,
    langCode: string,
    bookId: string,
    formats?: string
): Promise<void> {
    const query = new URLSearchParams({ lang: langCode });
    if (formats) query.set("formats", formats);
    await page.goto(
        `${kSegment}/language:${langCode}/book/${bookId}?${query.toString()}`
    );
    await expect(detailsLink(page)).toBeVisible();
    await expect(page.getByRole("main").locator("h1").first()).toBeVisible();
}

function downloadLink(page: Page) {
    return page.getByRole("main").locator("a[download]");
}

function detailsLink(page: Page) {
    return page
        .getByRole("main")
        .getByRole("link", { name: "Details on BloomLibrary.org" });
}

/** The Download button of a book's page: the file it links to and the size it shows under
 * "Download" (empty until the page has the size), or undefined when the page offers none. */
export async function getAppHostedDownload(
    page: Page
): Promise<{ href: string; size: string } | undefined> {
    const link = downloadLink(page);
    if ((await link.count()) === 0) return undefined;
    const lines = (await link.innerText())
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line);
    expect(lines[0], "The Download button should say Download").toMatch(
        /^download$/i
    );
    return {
        href: (await link.getAttribute("href")) ?? "",
        size: lines[1] ?? "",
    };
}

/**
 * Press Download on a book's page, as a reader does to get the book. Returns when the browser has
 * started downloading the file (a test answers it with `watchFileDownloads`).
 */
export async function pressAppHostedDownload(page: Page): Promise<void> {
    const download = page.waitForEvent("download", { timeout: 30_000 });
    await downloadLink(page).click();
    await download;
}

/** The address of a book's page's "Details on BloomLibrary.org" link. */
export async function getDetailsOnBloomLibraryLink(
    page: Page
): Promise<string> {
    return (await detailsLink(page).getAttribute("href")) ?? "";
}
