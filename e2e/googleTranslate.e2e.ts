import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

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
// No test can open Chrome's own Translate menu, so this test does to the page what Google
// Translate does to it, with Portuguese for the words that it clicks. Whether Chrome's real
// translation still leaves the site usable stays for a person to check.

const kPortuguese: Record<string, string> = {
    Read: "Ler",
};

/**
 * From now on, change the page as Google Translate does when it translates it: replace every text
 * node with <font><font>its translation</font></font>, the text nodes already there and every one
 * that appears later. Returns at once; the change goes on while the test browses.
 */
async function translateAsGoogleTranslateDoes(page: Page): Promise<void> {
    await page.evaluate((dictionary) => {
        const translateTextNode = (node: Text) => {
            const parent = node.parentNode;
            const text = node.nodeValue ?? "";
            if (!parent || text.trim() === "") return;
            const parentName = parent.nodeName;
            if (
                ["SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA"].includes(parentName)
            )
                return;
            // Google Translate's own <font> elements are already translated.
            if (
                parentName === "FONT" &&
                (parent as Element).hasAttribute("data-translated")
            )
                return;
            const translation = dictionary[text.trim()] ?? text;
            const outer = document.createElement("font");
            outer.setAttribute("style", "vertical-align: inherit;");
            const inner = document.createElement("font");
            inner.setAttribute("style", "vertical-align: inherit;");
            inner.setAttribute("data-translated", "");
            inner.textContent = translation;
            outer.appendChild(inner);
            parent.insertBefore(outer, node);
            parent.removeChild(node);
        };
        const translateUnder = (root: Node) => {
            if (root.nodeType === Node.TEXT_NODE) {
                translateTextNode(root as Text);
                return;
            }
            const walker = document.createTreeWalker(
                root,
                NodeFilter.SHOW_TEXT
            );
            const textNodes: Text[] = [];
            while (walker.nextNode())
                textNodes.push(walker.currentNode as Text);
            textNodes.forEach(translateTextNode);
        };
        document.documentElement.lang = "pt";
        document.documentElement.classList.add("translated-ltr");
        translateUnder(document.body);
        // Like Google Translate, translate what the site adds or changes after this, a moment
        // later.
        new MutationObserver((mutations) => {
            const added: Node[] = [];
            for (const mutation of mutations) {
                if (mutation.type === "characterData")
                    added.push(mutation.target);
                mutation.addedNodes.forEach((node) => added.push(node));
            }
            setTimeout(() => {
                added
                    .filter((node) => node.isConnected)
                    .forEach(translateUnder);
            }, 50);
        }).observe(document.body, {
            childList: true,
            subtree: true,
            characterData: true,
        });
    }, kPortuguese);
}

function translatedTextCount(page: Page): Promise<number> {
    return page.locator("font[data-translated]").count();
}

test("[Test Case ID 694] the site keeps working while Google Translate translates it", async ({
    page,
}) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    // What the site shows when React fails to render a page. An error that React meets as it
    // changes the page outside rendering is thrown as an uncaught error instead.
    const oops = page.getByText("Oops! Something went wrong.");
    const languageCards = page.locator("a[href^='/language:']");
    const bookCards = page.locator("a[href*='book/']");

    // Open Bloom Library and wait for its language cards, which come from the server after the
    // page loads. Their names are truncated by react-truncate-markup.
    await page.goto("/");
    await expect(languageCards.first()).toBeVisible();

    // Translate the page to Portuguese.
    await translateAsGoogleTranslateDoes(page);
    expect(await translatedTextCount(page)).toBeGreaterThan(0);

    // Verify the page displays with no errors.
    const readTab = page.getByRole("tab", { name: "Ler" });
    await expect(readTab).toBeVisible();
    await expect(languageCards.first()).toBeVisible();
    await expect(oops).toHaveCount(0);
    expect(pageErrors).toEqual([]);

    // Click "LER" beside the Bloom logo, and verify that bloomlibrary.org/read opens.
    await readTab.click();
    await expect(page).toHaveURL(/\/read$/);

    // Verify the page displays with no errors: its language cards render, translated too.
    await expect(languageCards.first()).toBeVisible();
    await expect
        .poll(() =>
            languageCards.first().locator("font[data-translated]").count()
        )
        .toBeGreaterThan(0);
    await expect(oops).toHaveCount(0);
    expect(pageErrors).toEqual([]);

    // Browse around: open the first language, whose page lists its books on cards with truncated
    // titles, and then one of those books.
    await languageCards.first().click();
    await expect(page).toHaveURL(/\/language:/);
    await expect(bookCards.first()).toBeVisible();
    await expect
        .poll(() => bookCards.first().locator("font[data-translated]").count())
        .toBeGreaterThan(0);
    await expect(oops).toHaveCount(0);
    expect(pageErrors).toEqual([]);

    await bookCards.first().click();
    await expect(page).toHaveURL(/\/book\//);
    const bookTitle = page.getByRole("heading", { level: 1 }).first();
    await expect(bookTitle).toBeVisible();
    // The book page has rendered and been translated before the test looks for an error, since
    // a crash comes when React next changes a node that Google Translate replaced.
    await expect
        .poll(() => bookTitle.locator("font[data-translated]").count())
        .toBeGreaterThan(0);
    await expect(oops).toHaveCount(0);
    expect(pageErrors).toEqual([]);
});
