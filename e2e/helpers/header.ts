import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

// The header at the top of every page (header/Header.tsx): the Bloom logo, which links to the home
// page, and the tabs Read, Resources and About. The tab of the part of the site that the page is in
// is chosen (ThemeForLocation.tsx: an address under /resources/ is in Resources, one that ends
// with /about is the About page), and the header takes that part's color.

/** The header's tabs, left to right: each one's text and whether it is the chosen one. */
export async function getHeaderTabs(
    page: Page
): Promise<{ label: string; chosen: boolean }[]> {
    const tabs = page.getByRole("banner").getByRole("tab");
    await expect(tabs.first()).toBeVisible();
    return tabs.evaluateAll((elements) =>
        elements.map((tab) => ({
            label: (tab.textContent ?? "").trim(),
            chosen: tab.getAttribute("aria-selected") === "true",
        }))
    );
}

/** The label of the header's chosen tab, or undefined when none is chosen. */
export async function getChosenHeaderTab(
    page: Page
): Promise<string | undefined> {
    return (await getHeaderTabs(page)).find((tab) => tab.chosen)?.label;
}

/**
 * Click the header's tab `label` (Read, Resources or About), as a person does to go to that part
 * of the site. Returns when the address has changed to the tab's page and the tab is chosen. Fails
 * naming the tabs when there is none with that label.
 */
export async function chooseHeaderTab(
    page: Page,
    label: string
): Promise<void> {
    const tab = page
        .getByRole("banner")
        .getByRole("tab", { name: label, exact: true });
    if ((await tab.count()) === 0)
        throw new Error(
            `The header has no tab "${label}". Its tabs: ${(
                await getHeaderTabs(page)
            )
                .map((t) => `"${t.label}"`)
                .join(", ")}`
        );
    const addressBefore = page.url();
    await tab.click();
    await expect
        .poll(() => page.url(), {
            message: `The tab "${label}" should open its page`,
        })
        .not.toBe(addressBefore);
    await expect(tab).toHaveAttribute("aria-selected", "true");
}

/**
 * Click the Bloom logo at the left of the header, as a person does to go home. Returns when the
 * address is the home page's.
 */
export async function clickHeaderLogo(page: Page): Promise<void> {
    // The logo is an image in a link to "/", whose title is "Home".
    await page.getByRole("banner").locator("a[href='/']").first().click();
    await expect.poll(() => new URL(page.url()).pathname).toBe("/");
}

/**
 * The header's background color (a CSS color), which shows which part of the site it is in. The
 * header fades from one color to the next over half a second, so this waits for the fade to end.
 */
export async function getHeaderColor(page: Page): Promise<string> {
    const header = page.getByRole("banner");
    await expect(header).toBeVisible();
    return header.evaluate(async (el) => {
        await Promise.all(el.getAnimations().map((a) => a.finished));
        return getComputedStyle(el).backgroundColor;
    });
}
