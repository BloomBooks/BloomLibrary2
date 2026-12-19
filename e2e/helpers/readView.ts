import { expect } from "@playwright/test";
import type { Frame, FrameLocator, Locator, Page } from "@playwright/test";

// A book's READ view: the site's /player/<book id> page, which shows the book's harvested files in
// bloom-player, in an iframe. bloom-player shows one page at a time in a swiper, and keeps the
// pages on either side in the document, off screen. A widget page (Bloom's "Widget" page) holds
// an HTML5 widget that Bloom copied into the book's activities folder, and bloom-player shows the
// widget's own index.html in an iframe of its own, inside the page.

function player(page: Page): FrameLocator {
    return page.frameLocator("iframe");
}

/** The page that the player shows now. */
function shownPage(page: Page): Locator {
    return player(page).locator(".swiper-slide-active .bloom-page");
}

/** The iframe of a widget on the page that the player shows now, if the page is a widget page. */
function shownWidgetIframe(page: Page): Locator {
    return shownPage(page).locator("iframe[src*='/activities/']");
}

/**
 * The id of the page that the player shows now: what tells one page of the book from another,
 * since Bloom gives every page an id.
 */
export async function getShownPageId(page: Page): Promise<string> {
    return (await shownPage(page).getAttribute("id")) ?? "";
}

/**
 * Open the book's page and press READ, as a reader does. Returns when the player shows a page.
 */
export async function openReadView(page: Page, bookId: string): Promise<void> {
    await page.goto(`/book/${bookId}`);
    await page.getByRole("button", { name: /^READ/ }).first().click();
    await expect(
        shownPage(page),
        `READ of the book ${bookId} should show a page`
    ).toBeVisible({ timeout: 60_000 });
}

/**
 * When the browser blocked a talking book's audio from playing by itself, the player covers the
 * page with a big play button, and a reader's first act is to press it.
 */
async function pressBigPlayButtonIfShown(page: Page): Promise<void> {
    const bigPlayButton = player(page).locator(
        ".bigButtonOverlay .bigPlayButton"
    );
    if (await bigPlayButton.isVisible()) {
        await bigPlayButton.click();
        await expect(bigPlayButton).toBeHidden();
    }
}

/**
 * Turn the player's pages with its next-page arrow, as a reader does, until it shows a page that
 * holds a widget. Returns the address that the widget's iframe loads. While the player settles
 * after it opens a book, it can ignore a click on the arrow, so a click that has not turned the
 * page within a few seconds is made again; a click that did turn it is never repeated. Fails,
 * naming the pages that it went through, when the book ends before a widget page.
 */
export async function turnToFirstWidgetPage(page: Page): Promise<string> {
    const pagesSeen: string[] = [];
    const nextPageArrow = player(page).locator(".swiper-button-next").first();
    for (;;) {
        const pageId = await getShownPageId(page);
        pagesSeen.push(pageId);
        if ((await shownWidgetIframe(page).count()) > 0)
            return (await shownWidgetIframe(page).getAttribute("src")) ?? "";
        const atLastPage =
            !(await nextPageArrow.isVisible()) ||
            (await nextPageArrow.evaluate((arrow) =>
                arrow.classList.contains("swiper-button-disabled")
            ));
        if (atLastPage)
            throw new Error(
                `The book has no widget page; the player showed the pages ${pagesSeen.join(
                    ", "
                )}`
            );
        await pressBigPlayButtonIfShown(page);
        await expect(async () => {
            await nextPageArrow.click();
            await expect
                .poll(() => getShownPageId(page), { timeout: 4000 })
                .not.toBe(pageId);
        }).toPass({ timeout: 20_000 });
    }
}

/** The frame of the widget on the page that the player shows now. */
async function shownWidgetFrame(page: Page): Promise<Frame> {
    const frame = await (
        await shownWidgetIframe(page).elementHandle()
    )?.contentFrame();
    if (!frame)
        throw new Error("The page that the player shows has no widget frame");
    return frame;
}

/** The HTTP status of the widget's own index.html, as its frame loaded it. */
export async function getShownWidgetLoadStatus(page: Page): Promise<number> {
    const frame = await shownWidgetFrame(page);
    await frame.waitForLoadState("load");
    return frame.evaluate(() => {
        const [navigation] = performance.getEntriesByType(
            "navigation"
        ) as PerformanceNavigationTiming[];
        return navigation?.responseStatus ?? 0;
    });
}

/**
 * The number of the widget's own elements that show on screen (that have a size), other than its
 * body. A widget's scripts build what it shows, so a widget that runs shows some.
 */
export async function countShownWidgetElements(page: Page): Promise<number> {
    const frame = await shownWidgetFrame(page);
    return frame.evaluate(
        () =>
            Array.from(document.body.querySelectorAll("*")).filter(
                (element) => {
                    const box = element.getBoundingClientRect();
                    return box.width > 0 && box.height > 0;
                }
            ).length
    );
}

const kClicksKey = "e2eClicksThatReachedTheWidget";

/**
 * Click the middle of the widget on the page that the player shows now, as a reader does. Before
 * the click, the widget's window starts counting the presses that reach it
 * (countPressesThatReachedShownWidget reads the count). The count is kept in the widget's session
 * storage, so it survives when the click makes the widget load another of its own pages. Playwright
 * clicks where the widget shows, so when something of the player lies over the widget, the click
 * goes to that instead and the count stays at 0.
 */
export async function clickShownWidget(page: Page): Promise<void> {
    const frame = await shownWidgetFrame(page);
    await frame.evaluate((key) => {
        sessionStorage.setItem(key, "0");
        window.addEventListener(
            "pointerdown",
            () =>
                sessionStorage.setItem(
                    key,
                    String(Number(sessionStorage.getItem(key) ?? "0") + 1)
                ),
            { capture: true }
        );
    }, kClicksKey);
    const box = await shownWidgetIframe(page).boundingBox();
    if (!box) throw new Error("The widget's iframe has no size on screen");
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

/** How many presses reached the widget since clickShownWidget began counting them. */
export async function countPressesThatReachedShownWidget(
    page: Page
): Promise<number> {
    const frame = await shownWidgetFrame(page);
    return frame.evaluate(
        (key) => Number(sessionStorage.getItem(key) ?? "0"),
        kClicksKey
    );
}
