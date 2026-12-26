import { expect } from "@playwright/test";
import type {
    Frame,
    FrameLocator,
    Locator,
    Page,
    Route,
} from "@playwright/test";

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
//
// The readers of rows and breadcrumbs also read a frame in which another site embeds the library
// (helpers/embedding.ts).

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
 * Scroll every row and card that has not rendered yet into view, so that it renders, and press
 * every one-line row's Next arrow until it shows its last card. Fails if one stays unrendered.
 */
export async function revealLazyContent(page: Page | Frame): Promise<void> {
    await revealLazyPlaceholders(page);
    await scrollEveryCardRowToItsEnd(page);
    await revealLazyPlaceholders(page);
}

/**
 * Press the Next arrow of every one-line row of cards (CardSwiper.tsx) until the row shows its last
 * card, as a person does to see the whole row. Such a row draws only the cards that have been in
 * view, and leaves out all but its first 20 until it is scrolled, so a reader that did not scroll
 * would see only the first few.
 */
async function scrollEveryCardRowToItsEnd(page: Page | Frame): Promise<void> {
    const kNextArrow =
        "li[role='region'] .swiper-button-next:not(.swiper-button-disabled):not(.swiper-button-lock)";
    for (let press = 0; press < 500; press++) {
        const next = page.locator(kNextArrow).first();
        if ((await next.count()) === 0) return;
        await next.scrollIntoViewIfNeeded();
        await next.click();
    }
    throw new Error(
        "A row of cards still offered its Next arrow after 500 presses."
    );
}

async function revealLazyPlaceholders(page: Page | Frame): Promise<void> {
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
export async function getBookRows(page: Page | Frame): Promise<BookRow[]> {
    await revealLazyContent(page);
    return page.locator("li[role='region']").evaluateAll((rows) =>
        rows.map((row) => ({
            // The row's name; its h1 can also hold a book count. The home page's language chooser
            // names itself by its heading's id instead.
            heading: (
                row.getAttribute("aria-label") ??
                document.getElementById(
                    row.getAttribute("aria-labelledby") ?? ""
                )?.textContent ??
                ""
            ).trim(),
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
export async function getAllBookTitles(page: Page | Frame): Promise<string[]> {
    return (await getBookRows(page)).flatMap((row) => row.books);
}

/** The ids of every book on the page, from their links, each once, top to bottom. */
export async function getAllBookIds(page: Page): Promise<string[]> {
    await revealLazyContent(page);
    const hrefs = await page
        .getByRole("main")
        .locator("li[role='region'] a[href*='/book/']")
        .evaluateAll((links) =>
            links.map((link) => link.getAttribute("href") ?? "")
        );
    return [
        ...new Set(
            hrefs.map((href) => href.match(/\/book\/([^/?#]+)/)?.[1] ?? "")
        ),
    ].filter((id) => id);
}

/** One of the page's breadcrumbs: its text, and whether it is a link to its page. */
export interface Breadcrumb {
    label: string;
    isLink: boolean;
}

// The breadcrumbs (Breadcrumbs.tsx) are a list whose first item is the link "Home".
function breadcrumbList(page: Page | Frame | FrameLocator) {
    return page
        .getByRole("main")
        .getByRole("list")
        .filter({
            has: page.getByRole("link", { name: "Home", exact: true }),
        })
        .first();
}

/** The page's breadcrumbs, from "Home" on. */
export async function getBreadcrumbs(
    page: Page | Frame | FrameLocator
): Promise<Breadcrumb[]> {
    return breadcrumbList(page)
        .locator(":scope > li")
        .evaluateAll((items) =>
            items.map((item) => ({
                label: (item.textContent ?? "").trim(),
                isLink: !!item.querySelector("a"),
            }))
        );
}

/**
 * Click the breadcrumb `label`, as a person does to go back to that page. Returns when the page
 * that it leads to has loaded: a collection's page shows its own breadcrumbs, and the home page
 * (the breadcrumb "Home") shows none. Fails, naming the breadcrumbs, when none is a
 * link with that label.
 */
export async function openBreadcrumb(page: Page, label: string): Promise<void> {
    const link = breadcrumbList(page).getByRole("link", {
        name: label,
        exact: true,
    });
    if ((await link.count()) === 0) {
        const crumbs = await getBreadcrumbs(page);
        throw new Error(
            `No breadcrumb links to "${label}"; the breadcrumbs are: ${crumbs
                .map((c) => `${c.label}${c.isLink ? "" : " (not a link)"}`)
                .join(" › ")}`
        );
    }
    const addressBefore = page.url();
    await link.click();
    await expect
        .poll(() => page.url(), {
            message: `The breadcrumb "${label}" should open its page`,
        })
        .not.toBe(addressBefore);
    // The home page shows no breadcrumbs; every other collection's page does once it has loaded.
    if (new URL(page.url()).pathname === "/")
        await expect(page.getByRole("main")).toBeVisible();
    else await waitForCollectionShown(page);
}

/**
 * The name that a collection's page shows at the top of its banner (Blurb.tsx's h1), such as
 * "French (français) books" on a language's page. Waits for the banner to show it. A page of part
 * of a collection (`<urlKey>/:topic:Math`) has no banner; use `getBreadcrumbs` there.
 */
export async function getCollectionHeading(page: Page): Promise<string> {
    // The banner comes before the rows of books, whose headings are h1s too.
    const heading = page.getByRole("main").locator("h1").first();
    await expect(heading).toBeVisible();
    return ((await heading.textContent()) ?? "").trim();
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
 * Press the Previous or Next arrow of the one-line row of cards (CardSwiper.tsx) that holds `card`
 * until the row shows it, as a person does to reach a card that the row has moved out of view.
 * The readers above leave each such row scrolled to its end.
 *
 * A row shows a card only where the row's swiper does not clip it and no arrow that it shows
 * covers it, which can be inside the window: a card under the Previous arrow at the row's left
 * edge is out of view. When the arrow that would bring the card in is disabled, the row can move
 * no further, and the card is left where it is.
 */
async function swipeCardIntoView(page: Page, card: Locator): Promise<void> {
    const row = page.locator("li[role='region']").filter({ has: card });
    for (let press = 0; press < 500; press++) {
        const side = await card.evaluate((el) => {
            const box = el.getBoundingClientRect();
            let left = 0;
            let right = window.innerWidth;
            const swiper = el.closest(".swiper-container");
            if (swiper) {
                const area = swiper.getBoundingClientRect();
                left = Math.max(left, area.left);
                right = Math.min(right, area.right);
                for (const arrow of Array.from(
                    swiper.querySelectorAll(
                        ":scope > .swiper-button-prev, :scope > .swiper-button-next"
                    )
                )) {
                    if (
                        getComputedStyle(arrow).visibility === "hidden" ||
                        getComputedStyle(arrow).display === "none"
                    )
                        continue;
                    const arrowBox = arrow.getBoundingClientRect();
                    if (arrow.classList.contains("swiper-button-prev"))
                        left = Math.max(left, arrowBox.right);
                    else right = Math.min(right, arrowBox.left);
                }
            }
            if (box.left < left) return "prev";
            if (box.right > right) return "next";
            return "shown";
        });
        if (side === "shown") return;
        const arrow = row
            .locator(
                `.swiper-button-${side}:not(.swiper-button-disabled):not(.swiper-button-lock)`
            )
            .first();
        if ((await arrow.count()) === 0) return;
        await arrow.scrollIntoViewIfNeeded();
        await arrow.click();
    }
    throw new Error(
        "A card was still out of view after 500 presses of its row's arrows."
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
    // A row shows "Loading Cards..." before it draws its cards, and a lazy row draws them only
    // once it is scrolled into view, so read the cards again until the one wanted is there.
    let labels: string[] = [];
    try {
        await expect
            .poll(async () => {
                labels = (await getCollectionCards(page)).map((c) => c.label);
                return labels.includes(label);
            })
            .toBe(true);
    } catch {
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
    await swipeCardIntoView(page, card.first());
    await card.first().click();
    await page.waitForURL(target);
    await waitForCollectionShown(page);
}

/**
 * The number in the page's "N books": the banner's count on a collection's page (unless its layout
 * reports books and languages instead, as by-language does), or the count under the breadcrumbs on
 * a page of a part of a collection, such as one that a "More" card opens. Undefined until the page
 * shows it.
 */
export async function getBookCount(page: Page): Promise<number | undefined> {
    const pattern = /^\s*([\d,]+) books?\s*$/;
    const counts = await page
        .getByRole("main")
        .getByText(pattern)
        .evaluateAll((elements) =>
            elements
                // A card that leads to another collection shows that collection's count.
                .filter((element) => !element.closest(".book-count"))
                .map((element) => element.textContent ?? "")
        );
    if (counts.length === 0) return undefined;
    return Number(pattern.exec(counts[0])![1].replace(/,/g, ""));
}

// The card that ends a row of books that has more than it shows (MoreCard.tsx).
const kMoreCardText = "See more of these books.";

function bookRow(page: Page, heading: string) {
    return page.locator(`li[role='region'][aria-label="${heading}"]`);
}

/** The headings of the rows of books that end with a "More" card, top to bottom. */
export async function getRowsWithMoreCard(page: Page): Promise<string[]> {
    await revealLazyContent(page);
    return page
        .locator("li[role='region']")
        .filter({
            has: page.getByRole("link", { name: kMoreCardText, exact: true }),
        })
        .evaluateAll((rows) =>
            rows.map((row) => (row.getAttribute("aria-label") ?? "").trim())
        );
}

/**
 * Click the "More" card at the end of the row headed `heading`, as a person does to see all of
 * the row's books. Returns when the page that it opens shows its collection. Fails naming the rows
 * that have a "More" card when that row has none.
 */
export async function openMoreCard(page: Page, heading: string): Promise<void> {
    await revealLazyContent(page);
    const card = bookRow(page, heading).getByRole("link", {
        name: kMoreCardText,
        exact: true,
    });
    if ((await card.count()) === 0) {
        const rows = await getRowsWithMoreCard(page);
        throw new Error(
            `The row "${heading}" has no "More" card. The rows that have one: ${
                rows.map((r) => `"${r}"`).join(", ") || "none"
            }`
        );
    }
    const target = new URL(
        (await card.first().getAttribute("href")) ?? "",
        page.url()
    ).href;
    await swipeCardIntoView(page, card.first());
    await card.first().click();
    await page.waitForURL(target);
    await waitForCollectionShown(page);
}

/** One language of a book card's list of languages: its name as the card shows it, and the
 * names (their tooltips) of the feature icons that follow it. */
export interface BookCardLanguage {
    name: string;
    featureIcons: string[];
}

/** What one book card (BookCard.tsx) shows. */
export interface BookCardInfo {
    /** The book's id, from the card's link. */
    bookId: string;
    /** The title as the card shows it, with "..." where the card cut it short. */
    title: string;
    /** The address of the thumbnail that the card shows. */
    thumbnail: string;
    /** Whether the browser has loaded that thumbnail. */
    thumbnailLoaded: boolean;
    /** The languages as the card lists them, first to last. */
    languages: BookCardLanguage[];
}

/** Every book card on the page, top to bottom, after scrolling each row and card into view. */
export async function getBookCards(page: Page): Promise<BookCardInfo[]> {
    await revealLazyContent(page);
    return page
        .getByRole("main")
        .locator("a[href*='/book/']")
        .evaluateAll((cards) =>
            cards.map((card) => {
                const image = card.querySelector(
                    ":scope > img"
                ) as HTMLImageElement | null;
                // A book card holds its thumbnail, its level bar (a div), its title (a div), and
                // then its languages and features (a div whose span holds each language's name as
                // text, its feature icons as svg elements whose title attribute names the feature, and ", "
                // between them).
                const title = card.querySelector(":scope > img + div + div");
                const list = title?.nextElementSibling?.querySelector("span");
                const languages: {
                    name: string;
                    featureIcons: string[];
                }[] = [];
                let current:
                    | { name: string; featureIcons: string[] }
                    | undefined;
                for (const node of Array.from(list?.childNodes ?? [])) {
                    if (node.nodeType === Node.TEXT_NODE) {
                        for (const [i, part] of (node.textContent ?? "")
                            .split(",")
                            .entries()) {
                            if (i > 0) current = undefined;
                            if (!part.trim()) continue;
                            if (!current) {
                                current = { name: "", featureIcons: [] };
                                languages.push(current);
                            }
                            current.name += part.trim();
                        }
                    } else if (node.nodeName.toLowerCase() === "svg")
                        current?.featureIcons.push(
                            (
                                (node as Element).getAttribute("title") ?? ""
                            ).trim()
                        );
                    else if (node.textContent?.trim()) {
                        // a language name that the card shows in bold
                        current = {
                            name: node.textContent.trim(),
                            featureIcons: [],
                        };
                        languages.push(current);
                    }
                }
                return {
                    bookId:
                        (card.getAttribute("href") ?? "").match(
                            /\/book\/([^/?#]+)/
                        )?.[1] ?? "",
                    title: (title?.textContent ?? "").trim(),
                    thumbnail: image?.currentSrc || image?.src || "",
                    thumbnailLoaded:
                        !!image && image.complete && image.naturalWidth > 0,
                    languages,
                };
            })
        );
}

/**
 * Click the card of the book whose id is `bookId`, as a person does to open the book. Returns when
 * the book's page shows the book's title. Fails naming the books whose cards the page shows when
 * none is that book's.
 */
export async function openBookCard(page: Page, bookId: string): Promise<void> {
    await revealLazyContent(page);
    const card = page
        .getByRole("main")
        .locator(`a[href*='/book/${bookId}']`)
        .first();
    if ((await card.count()) === 0) {
        const cards = await getBookCards(page);
        throw new Error(
            `The page has no card of the book ${bookId}. Its book cards: ${
                cards.map((c) => `"${c.title}" (${c.bookId})`).join(", ") ||
                "none"
            }`
        );
    }
    await card.scrollIntoViewIfNeeded();
    await card.click();
    await page.waitForURL(new RegExp(`/book/${bookId}([?#]|$)`));
    // A book's page names the book in its h1 once it has the book's record.
    await expect(page.getByRole("main").locator("h1").first()).toBeVisible();
}

/** A link at the top of a collection's page that downloads a set of its books, or that gets an app
 * of its language: its words and the address that it goes to. */
export interface CollectionDownloadButton {
    label: string;
    href: string;
}

// The words of the buttons that download a collection's BloomPUB bundle or Bloom source bundle
// (DownloadBundleButton in CollectionPage.tsx), and the alternative text of the Alpha Tiles logo on
// the card that gets the collection's Alpha Tiles app (AlphaTilesButton.tsx).
const kBundleButtonLabels = [
    "Download this set of books to Bloom Reader",
    "Download this set of shellbooks for translating in Bloom Editor",
];
const kAlphaTilesLogoAlt = "Alpha Tiles Logo";

function collectionDownloadButtons(page: Page): Locator {
    const links = page.getByRole("main").getByRole("link");
    return links
        .filter({
            hasText: new RegExp(`^\\s*(${kBundleButtonLabels.join("|")})\\s*$`),
        })
        .or(
            links.filter({
                has: page.locator(`img[alt="${kAlphaTilesLogoAlt}"]`),
            })
        );
}

/**
 * The buttons that the collection's page offers to download a set of its books (a BloomPUB bundle,
 * a Bloom source bundle) or to get its Alpha Tiles app, top to bottom. Their words are as the
 * page shows them, with each line break as a space.
 */
export async function getCollectionDownloadButtons(
    page: Page
): Promise<CollectionDownloadButton[]> {
    await waitForCollectionShown(page);
    return collectionDownloadButtons(page).evaluateAll((links) =>
        links.map((link) => {
            // Its text nodes, not innerText, since the bundle buttons show their words in capitals.
            const texts: string[] = [];
            const walker = document.createTreeWalker(
                link,
                NodeFilter.SHOW_TEXT
            );
            while (walker.nextNode())
                texts.push(walker.currentNode.nodeValue ?? "");
            return {
                label: texts.join(" ").replace(/\s+/g, " ").trim(),
                href: link.getAttribute("href") ?? "",
            };
        })
    );
}

/**
 * Press the collection's download button whose words start with `label`, as a person does, and
 * return the address that the browser then asked for. The answer is an empty file, so nothing is
 * downloaded from the real address. Fails naming the buttons that the page offers when none has
 * those words.
 */
export async function pressCollectionDownloadButton(
    page: Page,
    label: string
): Promise<string> {
    const buttons = await getCollectionDownloadButtons(page);
    const button = buttons.find((b) => b.label.startsWith(label));
    if (!button)
        throw new Error(
            `The collection's page offers no button "${label}". It offers: ${
                buttons.map((b) => `"${b.label}"`).join(", ") || "none"
            }`
        );
    const target = new URL(button.href, page.url()).href;
    // Routes added later run first, so this one answers before the fake library's.
    let resolveAsked: (address: string) => void;
    const asked = new Promise<string>((resolve) => (resolveAsked = resolve));
    const answer = async (route: Route) => {
        resolveAsked(route.request().url());
        await route.fulfill({
            status: 200,
            contentType: "application/octet-stream",
            headers: { "Content-Disposition": "attachment" },
            body: "",
        });
    };
    const isTarget = (url: URL) => url.href === target;
    await page.context().route(isTarget, answer);
    try {
        await collectionDownloadButtons(page)
            .filter({ hasText: label })
            .first()
            .click();
        return await asked;
    } finally {
        await page.context().unroute(isTarget, answer);
    }
}

/** How far down the page is scrolled, in pixels. */
export async function getScrollTop(page: Page): Promise<number> {
    return page.evaluate(() => window.scrollY);
}

/** Scroll the page down by `pixels`, as a person does with the scroll bar, once every row and card
 * has been drawn. Returns how far down the page is then. */
export async function scrollPageDownBy(
    page: Page,
    pixels: number
): Promise<number> {
    await revealLazyContent(page);
    await page.evaluate((y) => window.scrollTo(0, y), pixels);
    await expect.poll(() => getScrollTop(page)).toBe(pixels);
    return getScrollTop(page);
}
