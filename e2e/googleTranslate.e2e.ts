import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
    countTranslatedText,
    imitateGoogleTranslate,
    translateWithGoogle,
} from "./helpers/googleTranslate";

// Test case 694, "BL-15339 - Google Translate on blorg":
// https://app.notion.com/p/BL-15339-Google-Translate-on-blorg-3f24bb19df128182a26cc13663be82fd
//
// A person who has Chrome translate Bloom Library into their language can still browse it. Google
// Translate replaces each text node of the page with <font> elements that hold the translation, and
// keeps doing so as new text appears. React still holds the text nodes that it made, and when it
// later removes one (react-truncate-markup does this as it measures a card's title), the browser
// threw "The node to be removed is not a child of this node", and the site showed
// "Oops! Something went wrong." in place of the page (BL-15339). src/index.tsx now makes
// removeChild and insertBefore ignore such a node.
//
// Both tests translate the site into Portuguese and browse it as the case does. The first imitates
// Google Translate, so that it needs no server but the site's own. The second has Google's own
// translator translate the site; it is skipped when Google does not translate, so that an outage
// at Google never fails a pull request. No test can open Chrome's own Translate menu, which stays
// for a person to check.

// Google's translator runs a script from translate.google.com, which a Content Security Policy
// could refuse.
test.use({ bypassCSP: true });

test("[Test Case ID 694] the site keeps working while an imitation of Google Translate translates it", async ({
    page,
}) => {
    await browseTranslatedSite(page, () =>
        imitateGoogleTranslate(page, "pt", { Read: "Ler" })
    );
});

test("[Test Case ID 694] the site keeps working while Google's own translator translates it", async ({
    page,
}) => {
    await browseTranslatedSite(page, () => translateWithGoogle(page, "pt"));
});

/**
 * The case's steps: open Bloom Library, translate it with `translate`, and browse from the home
 * page to READ, a language and one of its books, checking at each step that the page shows,
 * translated, with no error.
 */
async function browseTranslatedSite(
    page: Page,
    translate: () => Promise<void>
): Promise<void> {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    // What the site shows when React fails to render a page. An error that React meets as it
    // changes the page outside rendering is thrown as an uncaught error instead.
    const oops = page.getByText("Oops! Something went wrong.");
    const expectNoError = async () => {
        await expect(oops).toHaveCount(0);
        expect(pageErrors).toEqual([]);
    };
    const languageCards = page.locator("a[href^='/language:']");
    const bookCards = page.locator("a[href*='book/']");
    // The header's first tab, "Read" in English.
    const readTab = page.getByRole("tab").first();

    // Open Bloom Library and wait for its language cards, which come from the server after the
    // page loads. Their names are truncated by react-truncate-markup.
    await page.goto("/");
    await expect(languageCards.first()).toBeVisible();

    // Translate the page to Portuguese.
    await translate();

    // Verify the page displays, translated, with no errors.
    await expect.poll(() => countTranslatedText(readTab)).toBeGreaterThan(0);
    await expect(readTab).not.toHaveText(/^Read$/i);
    await expect(languageCards.first()).toBeVisible();
    await expectNoError();

    // Click "Read" (translated) beside the Bloom logo, and verify that bloomlibrary.org/read
    // opens.
    await readTab.click();
    await expect(page).toHaveURL(/\/read$/);

    // Verify the page displays with no errors: its language cards render, translated too.
    await expect(languageCards.first()).toBeVisible();
    await expect
        .poll(() => countTranslatedText(languageCards.first()))
        .toBeGreaterThan(0);
    await expectNoError();

    // Browse around: open the first language, whose page lists its books on cards with truncated
    // titles, and then one of those books. (Google's translator leaves the cards' titles as they
    // are, so the check that the page has been translated reads its heading.)
    await languageCards.first().click();
    await expect(page).toHaveURL(/\/language:/);
    await expect(bookCards.first()).toBeVisible();
    const languageHeading = page.getByRole("heading", { level: 1 }).first();
    await expect
        .poll(() => countTranslatedText(languageHeading))
        .toBeGreaterThan(0);
    await expectNoError();

    await bookCards.first().click();
    await expect(page).toHaveURL(/\/book\//);
    const bookTitle = page.getByRole("heading", { level: 1 }).first();
    await expect(bookTitle).toBeVisible();
    // The book page has rendered and been translated before the test looks for an error, since
    // a crash comes when React next changes a node that Google Translate replaced.
    await expect.poll(() => countTranslatedText(bookTitle)).toBeGreaterThan(0);
    await expectNoError();
}
