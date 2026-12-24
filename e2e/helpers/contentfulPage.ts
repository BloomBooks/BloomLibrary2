import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

// A page of the site's own content from Contentful (pages/ContentfulPage.tsx), at
// `/page/<breadcrumbs>/<urlKey>`: Resources' pages, About, Downloads, Terms of Use. The site shows
// the entry's label as the page's heading unless the entry hides it, then its Markdown
// (BlorgMarkdown.tsx), or its rich text when it has no Markdown, in a div whose classes are
// "contentful-page" and the entry's urlKey. The browser tab's title is "Bloom Library: " and the
// label.
//
// Old addresses (Routes.tsx) take a person to the page that replaced them, some by the site's
// router and one (`.../release-notes`) by leaving for the docs site.

/** The address of the release notes on the docs site, where `.../release-notes` sends a person. */
export const kReleaseNotesAddress =
    "https://docs.bloomlibrary.org/Release-Notes";

function contentfulPageDiv(page: Page) {
    return page.locator("div.contentful-page");
}

/** What a Contentful page shows. */
export interface ShownContentfulPage {
    /** The urlKey of the entry that the page shows. */
    urlKey: string;
    /** The page's heading (its h1), or undefined when it shows none. */
    heading: string | undefined;
    /** The text of the page below its heading, one line for each line that it shows, blank lines left out. */
    text: string;
}

/**
 * Go to `address`, as a person does by typing it or following a link from outside the site, and
 * return when the page shows a Contentful page.
 */
export async function openContentfulPage(
    page: Page,
    address: string
): Promise<void> {
    await page.goto(address);
    await expect(
        contentfulPageDiv(page),
        `${address} should show a page of the site's own content`
    ).toBeVisible();
}

/** The Contentful page that the page shows, or undefined when it shows none. */
export async function getContentfulPage(
    page: Page
): Promise<ShownContentfulPage | undefined> {
    const div = contentfulPageDiv(page);
    if ((await div.count()) === 0) return undefined;
    return div.first().evaluate((element) => {
        const urlKey =
            Array.from(element.classList).find(
                (c) => c !== "base-contentful-page" && c !== "contentful-page"
            ) ?? "";
        const h1 = element.querySelector(":scope > h1");
        const text = Array.from(element.children)
            .filter((child) => child !== h1)
            .flatMap((child) => (child as HTMLElement).innerText.split("\n"))
            .map((line) => line.trim())
            .filter((line) => line !== "")
            .join("\n");
        return {
            urlKey,
            heading: h1 ? (h1.textContent ?? "").trim() : undefined,
            text,
        };
    });
}

/** The title of the browser's tab. */
export async function getBrowserTabTitle(page: Page): Promise<string> {
    return page.title();
}

/**
 * Click the link `label` in the Contentful page's text, as a reader does. Returns when the address
 * has changed, with whether the browser loaded the site again for it (a link that the site's
 * router follows does not). Fails naming the page's links when none has that label.
 */
export async function openLinkInContentfulPage(
    page: Page,
    label: string
): Promise<{ reloaded: boolean }> {
    const links = contentfulPageDiv(page).locator("a");
    const link = links.filter({ hasText: label });
    if ((await link.count()) === 0) {
        const offered = await links.allInnerTexts();
        throw new Error(
            `The page has no link "${label}"; its links are: ${JSON.stringify(
                offered
            )}`
        );
    }
    await page.evaluate(() => {
        ((window as unknown) as Record<string, unknown>).__e2eSameLoad = true;
    });
    const before = page.url();
    await link.first().click();
    await expect
        .poll(() => page.url(), {
            message: `The link "${label}" should open another address`,
        })
        .not.toBe(before);
    await page.waitForLoadState("domcontentloaded");
    const sameLoad = await page.evaluate(
        () => ((window as unknown) as Record<string, unknown>).__e2eSameLoad
    );
    return { reloaded: sameLoad !== true };
}

/**
 * Answer the browser's requests to the docs site (docs.bloomlibrary.org) with an empty page, which
 * the fake library would otherwise refuse, and keep the address of each. Call before the step
 * that leaves for the docs site.
 */
export async function watchVisitsToDocsSite(page: Page): Promise<string[]> {
    const visited: string[] = [];
    await page.route("https://docs.bloomlibrary.org/**", async (route) => {
        visited.push(route.request().url());
        await route.fulfill({
            status: 200,
            contentType: "text/html",
            body: "<html><body>Bloom docs</body></html>",
        });
    });
    return visited;
}
