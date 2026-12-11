import type { Locator } from "@playwright/test";
import { expect, test } from "./fixtures";

// The home page's "Find Books By Language" row: a search shows the matching languages from the
// row's first card, even after the user has scrolled the row to the right.

/** How far the row's first card is from the row's left edge, in pixels. */
async function firstCardOffset(row: Locator): Promise<number> {
    return row.evaluate((section) => {
        const swiper = section.querySelector(".swiper-container")!;
        const firstCard = swiper.querySelector(".swiper-slide")!;
        return Math.round(
            firstCard.getBoundingClientRect().left -
                swiper.getBoundingClientRect().left
        );
    });
}

test("a language search after scrolling the row shows the matches from the first card", async ({
    page,
}) => {
    await page.goto("/");
    // The row is the nearest element around the heading that holds the language search box.
    const heading = page.getByText("Find Books By Language", { exact: true });
    await heading.evaluate((h) => {
        let section: Element | null = h;
        while (section && !section.querySelector("input"))
            section = section.parentElement;
        section!.setAttribute("data-e2e", "language-row");
    });
    const row = page.locator("[data-e2e=language-row]");
    await expect(row.locator(".swiper-container")).toHaveCount(1);
    const firstCardName = (
        await row.locator(".swiper-slide h2").first().innerText()
    ).trim();

    const next = row.locator(".swiper-button-next");
    for (let i = 0; i < 4; i++) await next.click();
    await expect.poll(() => firstCardOffset(row)).toBeLessThan(-100);

    // The name of the row's first language matches few languages, too few to fill the row.
    await row.locator("input").fill(firstCardName);
    await expect(row.locator(".swiper-slide").first()).toContainText(
        firstCardName
    );
    await expect
        .poll(() => row.locator(".swiper-slide").count())
        .toBeLessThanOrEqual(6);
    await expect.poll(() => firstCardOffset(row)).toBe(0);
});
