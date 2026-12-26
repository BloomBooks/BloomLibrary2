import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { revealLazyContent } from "./collectionPage";

// The home page (`/`, the collection "root.read" in CollectionPage.tsx) and what it shares with
// every collection's page: its banner (ContentfulBanner.tsx), the language chooser "Find Books By
// Language" (LanguageGroup.tsx, a child collection with the urlKey "language-chooser"), and the
// "page not found" message that a collection's page shows when no collection has its address
// (PageNotFound.tsx).
//
// The language chooser is a row of language cards (LanguageCard.tsx): each a link to
// `/language:<code>`, with the language's name in its h2, its other names above, and "N books"
// at its foot. Like every one-line row of cards, it draws only the cards that have been in view,
// so the readers press its Next arrow to its end first.

/**
 * Open the home page, as a person does by going to Bloom Library. Returns when the page shows its
 * banner's title.
 */
export async function openHomePage(page: Page): Promise<void> {
    await page.goto("/");
    await expect(bannerTitle(page)).toBeVisible();
}

function bannerTitle(page: Page) {
    return page.getByRole("main").locator("#contrast-overlay h1").first();
}

/** The banner at the top of a collection's page: its title and its description's text. */
export async function getBanner(
    page: Page
): Promise<{ title: string; description: string }> {
    const title = bannerTitle(page);
    await expect(title).toBeVisible();
    return {
        title: (await title.innerText()).trim(),
        // The description is the markdown block that follows the title.
        description: ((await title.evaluate(
            (h1) => h1.nextElementSibling?.textContent ?? ""
        )) as string).trim(),
    };
}

/** What the banner shows of its pictures, each by the file name that ends its address. */
export interface BannerPictures {
    /** The picture behind the banner's text, or undefined when it has none. */
    background: string | undefined;
    /** The logo beside the banner's text and its alternative text, or undefined when it has none. */
    logo: { fileName: string; altText: string } | undefined;
}

function bannerOverlay(page: Page) {
    return page.getByRole("main").locator("#contrast-overlay").first();
}

function fileNameOf(address: string): string {
    return decodeURIComponent(
        new URL(address, "https://x/").pathname.split("/").pop() ?? ""
    );
}

/** The pictures that the banner at the top of a collection's page shows, once it shows its title.
 * The background picture is the CSS background of the box around the banner's text. */
export async function getBannerPictures(page: Page): Promise<BannerPictures> {
    await expect(bannerTitle(page)).toBeVisible();
    const overlay = bannerOverlay(page);
    const backgroundCss = await overlay.evaluate(
        (box) => getComputedStyle(box.parentElement!).backgroundImage
    );
    const background = /url\("?([^")]+)"?\)/.exec(backgroundCss)?.[1];
    const logo = overlay.locator("img").first();
    const hasLogo = (await logo.count()) > 0;
    if (hasLogo) await expect(logo).toBeVisible();
    return {
        background: background ? fileNameOf(background) : undefined,
        logo: hasLogo
            ? {
                  fileName: fileNameOf((await logo.getAttribute("src")) ?? ""),
                  altText: (await logo.getAttribute("alt")) ?? "",
              }
            : undefined,
    };
}

/**
 * The credits of the banner's background picture, which a person reads by pointing at the banner's
 * "Image Credits" button, or undefined when the banner offers no such button.
 */
export async function getBannerPictureCredits(
    page: Page
): Promise<string | undefined> {
    await expect(bannerTitle(page)).toBeVisible();
    const button = bannerOverlay(page).getByRole("button", {
        name: "Image Credits",
    });
    if ((await button.count()) === 0) return undefined;
    await button.hover();
    const tooltip = page.getByRole("tooltip");
    await expect(tooltip).toBeVisible();
    const credits = (await tooltip.innerText()).trim();
    // Move away, so that the tooltip does not cover what the test looks at next.
    await page.mouse.move(0, 0);
    await expect(tooltip).toBeHidden();
    return credits;
}

/** One card of the language chooser. */
export interface LanguageChooserCard {
    /** The address that it opens, such as `/language:fr`. */
    href: string;
    /** The language's name in its h2 (its autonym). */
    name: string;
    /** The other names above it, such as the English name. */
    otherNames: string;
    /** Its "N books", or undefined when it shows no count. */
    bookCount: number | undefined;
}

function languageChooser(page: Page) {
    return page.locator(
        "li[role='region'][aria-labelledby='findBooksByLanguage']"
    );
}

/** The cards that the language chooser shows now, first to last. */
export async function getLanguageChooserCards(
    page: Page
): Promise<LanguageChooserCard[]> {
    await expect(languageChooser(page)).toBeVisible();
    await revealLazyContent(page);
    return languageChooser(page)
        .locator("a[href^='/language:']")
        .evaluateAll((cards) =>
            cards.map((card) => {
                const h2 = card.querySelector("h2");
                const count = /^([\d,]+) books?$/.exec(
                    (h2?.nextElementSibling?.textContent ?? "").trim()
                );
                return {
                    href: card.getAttribute("href") ?? "",
                    name: (h2?.textContent ?? "").trim(),
                    otherNames: (
                        h2?.previousElementSibling?.textContent ?? ""
                    ).trim(),
                    bookCount: count
                        ? Number(count[1].replace(/,/g, ""))
                        : undefined,
                };
            })
        );
}

/** The number in the language chooser's "N Languages", or undefined until it shows it. */
export async function getLanguageChooserCount(
    page: Page
): Promise<number | undefined> {
    const count = languageChooser(page).getByText(/^[\d,]+ Languages$/);
    if ((await count.count()) === 0) return undefined;
    return Number((await count.innerText()).replace(/[^\d]/g, ""));
}

/**
 * Type `text` in the language chooser's box ("enter partial language name"), replacing what was
 * there, as a person does to find a language. Returns when the chooser has redrawn its cards, or
 * its message that no language matches.
 */
export async function typeInLanguageChooser(
    page: Page,
    text: string
): Promise<void> {
    const box = languageChooser(page).getByRole("textbox");
    await box.fill("");
    await box.pressSequentially(text);
    await expect(box).toHaveValue(text);
}

/** The language chooser's message that no language matches what was typed, if it shows one. */
export async function getLanguageChooserMessage(
    page: Page
): Promise<string | undefined> {
    const message = languageChooser(page).getByText(
        /^We could not find any book with languages matching/
    );
    if ((await message.count()) === 0) return undefined;
    return (await message.innerText()).trim();
}

/** Whether the page says that it cannot find the page asked for. */
export async function isPageNotFoundShown(page: Page): Promise<boolean> {
    return (
        (await page
            .getByText("We can't seem to find the page you're looking for.")
            .count()) > 0
    );
}
