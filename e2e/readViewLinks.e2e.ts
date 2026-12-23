import { randomUUID } from "node:crypto";
import type { FrameLocator, Locator, Page } from "@playwright/test";
import { kGames2027Tag } from "../src/model/BloomPlayerChoice";
import { expect, test } from "./fixtures";
import {
    kTestBookShow,
    serveTestBook,
    testBookBaseUrl,
} from "./helpers/harvestedFiles";
import { getPlayerFolder } from "./helpers/readView";

// Test case 832, "Navigation Buttons and Hyperlinks", its Bloom Library sections ("Harvester" and
// "Reharvest an Older Book"):
// https://app.notion.com/p/Navigation-Buttons-and-Hyperlinks-3f24bb19df1281079946dcd3fd5a3fc6
//
// In a harvested book's READ view, each kind of link that Bloom puts in a book works: a hyperlink
// in text, a Book Grid page, and navigation buttons to a page of the book, to another book and to
// a web address. After a link takes the reader to another page or book, the Back arrow returns
// them to the page that they left.
//
// The case uploads a book with such links, and the books it links to, and waits for dev's
// harvester. Here the test makes the two books on dev, and serves their harvested files from
// e2e/testBooks: "links", with every kind of link, and "linked", the book that they go to. The
// link to another book goes through the site's own service worker (src/book-navigation-
// interceptor-sw.js), which finds the linked book among dev's books by its bookInstanceId.
// The test runs once in each of the site's copies of bloom-player (src/model/BloomPlayerChoice.ts),
// since the service worker acts only on requests that come from one of them.
// The case's first section, checked in Bloom's BloomPUB preview, belongs to BloomDesktop's tests.

const kLinksBookPages = {
    textLink: "This page has a",
    buttons: "Button to page four",
    grid: "Grid link to the linked book",
    pageFour: "This is page four.",
};
const kLinkedBookText = "This is the linked book.";

function player(page: Page): FrameLocator {
    return page.frameLocator("iframe");
}

/**
 * The player's text `text`. The player keeps the pages on either side in the document, off screen,
 * so the test checks that such text is in the viewport, not merely there.
 */
function onScreen(page: Page, text: string): Locator {
    return player(page).getByText(text).first();
}

function nextPageArrow(page: Page): Locator {
    return player(page).locator(".swiper-button-next").first();
}

/** Turn to the next page with the player's arrow, and wait until the page with `text` shows. */
async function turnToNextPage(page: Page, text: string): Promise<void> {
    await nextPageArrow(page).click();
    await expect(onScreen(page, text)).toBeInViewport();
}

/**
 * Turn to the next page just after Back has brought the player back from another book. The player
 * then reopens this book at the page that the reader left, and while it settles it can ignore a
 * click on the arrow, so the click is made again when the page has not turned within a few
 * seconds. A click that did turn the page makes the text show, so no click is repeated after it.
 */
async function turnToNextPageAfterBack(
    page: Page,
    text: string
): Promise<void> {
    await expect(async () => {
        await nextPageArrow(page).click();
        await expect(onScreen(page, text)).toBeInViewport({ timeout: 4000 });
    }).toPass({ timeout: 20_000 });
}

/** Click `link` in the player, and return the address of the tab that it opens. */
async function addressOfTabOpenedBy(page: Page, linkText: string) {
    const newTab = page.context().waitForEvent("page");
    await onScreen(page, linkText).click();
    const tab = await newTab;
    await tab.waitForLoadState("domcontentloaded");
    const address = tab.url();
    await tab.close();
    return address;
}

for (const { tags, playerFolder } of [
    { tags: [], playerFolder: "/bloom-player/" },
    { tags: [kGames2027Tag], playerFolder: "/bloom-player/games-2027/" },
]) {
    test(`READ follows each kind of link in a harvested book, and Back returns from a jump, in ${playerFolder}`, async ({
        page,
        context,
        devBooks,
    }) => {
        // The links open web pages in new tabs; answer them here rather than from the web.
        await context.route("https://example.org/**", (route) =>
            route.fulfill({
                body: "<p>A page that a link opened</p>",
                contentType: "text/html",
            })
        );

        const linkedInstanceId = randomUUID();
        const linksInstanceId = randomUUID();
        await serveTestBook(context, {
            bookInstanceId: linkedInstanceId,
            folder: "linked",
            title: "Linked",
        });
        await serveTestBook(context, {
            bookInstanceId: linksInstanceId,
            folder: "links",
            title: "Links",
            replacements: { linkedBookInstanceId: linkedInstanceId },
        });
        await devBooks.make({
            bookInstanceId: linkedInstanceId,
            baseUrl: testBookBaseUrl(linkedInstanceId),
            show: kTestBookShow,
        });
        const linksBook = await devBooks.make({
            bookInstanceId: linksInstanceId,
            baseUrl: testBookBaseUrl(linksInstanceId),
            show: kTestBookShow,
            tags,
        });

        await test.step("READ opens the book", async () => {
            await page.goto(`/book/${linksBook.id}`);
            await page.getByRole("button", { name: /^READ/ }).first().click();
            await expect(
                onScreen(page, kLinksBookPages.textLink)
            ).toBeInViewport({
                timeout: 60_000,
            });
            expect(await getPlayerFolder(page)).toBe(playerFolder);
        });

        await test.step("a hyperlink in text opens its web page", async () => {
            expect(await addressOfTabOpenedBy(page, "text hyperlink")).toBe(
                "https://example.org/text-link"
            );
        });

        await test.step(
            "a navigation button to a web address opens it",
            async () => {
                await turnToNextPage(page, kLinksBookPages.buttons);
                expect(
                    await addressOfTabOpenedBy(page, "Button to a web page")
                ).toBe("https://example.org/navigation-button");
            }
        );

        await test.step(
            "a navigation button to a page goes there, and Back returns",
            async () => {
                await onScreen(page, kLinksBookPages.buttons).click();
                await expect(
                    onScreen(page, kLinksBookPages.pageFour)
                ).toBeInViewport();
                await player(page).getByTestId("history-back-button").click();
                await expect(
                    onScreen(page, kLinksBookPages.buttons)
                ).toBeInViewport();
            }
        );

        await test.step(
            "a navigation button to another book opens it, and Back returns",
            async () => {
                await onScreen(page, "Button to the linked book").click();
                await expect(onScreen(page, kLinkedBookText)).toBeInViewport({
                    timeout: 30_000,
                });
                await player(page).getByTestId("history-back-button").click();
                await expect(
                    onScreen(page, kLinksBookPages.buttons)
                ).toBeInViewport({
                    timeout: 30_000,
                });
            }
        );

        await test.step(
            "a Book Grid page's button opens its book",
            async () => {
                await turnToNextPageAfterBack(page, kLinksBookPages.grid);
                await onScreen(page, kLinksBookPages.grid).click();
                await expect(onScreen(page, kLinkedBookText)).toBeInViewport({
                    timeout: 30_000,
                });
            }
        );
    });
}
