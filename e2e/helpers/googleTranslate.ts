import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

// Translating Bloom Library's pages as a person does when they have Chrome translate the site.
// Google Translate replaces each text node of the page with <font> elements that hold the
// translation, and keeps doing so as new text appears. A test can do that in two ways:
// - imitateGoogleTranslate, which needs no server, so that a pull request never waits on Google;
// - translateWithGoogle, which loads Google's own translator (element.js, the script that the
//   "Google Translate" website widget runs, which changes the page's text nodes as Chrome's
//   translation does) into the page and has it translate. It needs Google's servers, and skips the test when
//   they do not translate. Its test needs `test.use({ bypassCSP: true })`, so that a page that
//   sends a Content Security Policy still runs Google's script.
// No test can open Chrome's own Translate menu, which is part of Chrome, not of the page.

/** Google's address for its translator, which calls the function named by `cb` once it loads. */
const kGoogleTranslateElementScript =
    "https://translate.google.com/translate_a/element.js?cb=e2eGoogleTranslateReady";

/** How long the test waits for each thing that Google does before it gives up and skips. */
const kGoogleWaitMs = 20_000;

/**
 * Translate the page into `languageCode` (such as "pt") with Google's own translator, as a person
 * does who has Google translate the site: load Google's script, and choose the language in the
 * list that it adds to the page. Returns once Google has translated some of the page's text; it
 * goes on translating what appears later while the test browses. Google's servers are outside
 * this suite's control, so when Google's script does not load, or Google does not translate the
 * page, the test is skipped, with Google's failure as the reason, rather than failed.
 */
export async function translateWithGoogle(
    page: Page,
    languageCode: string
): Promise<void> {
    // The page loads Google's script itself, with a time limit of its own: a request to Google
    // that stalls would otherwise hold the test until its timeout fails it.
    const scriptLoad = await page.evaluate(
        ({ url, limitMs }) => {
            const host = document.createElement("div");
            host.id = "e2e-google-translate";
            document.body.appendChild(host);
            const w = window as any;
            w.e2eGoogleTranslateReady = () => {
                new w.google.translate.TranslateElement(
                    { pageLanguage: "en", autoDisplay: false },
                    host.id
                );
            };
            return new Promise<string>((resolve) => {
                const script = document.createElement("script");
                script.src = url;
                script.onload = () => resolve("loaded");
                script.onerror = () => resolve("the request failed");
                setTimeout(
                    () => resolve(`no answer within ${limitMs / 1000} s`),
                    limitMs
                );
                document.head.appendChild(script);
            });
        },
        { url: kGoogleTranslateElementScript, limitMs: kGoogleWaitMs }
    );
    if (scriptLoad !== "loaded")
        skipBecauseGoogleFailed(
            `its script (${kGoogleTranslateElementScript}) did not load: ${scriptLoad}`
        );

    // Google's script adds a list of languages to the page, and translates when one is chosen.
    const languageList = page.locator("#e2e-google-translate select");
    const choice = languageList.locator(`option[value='${languageCode}']`);
    if (!(await becomesTrue(async () => (await choice.count()) > 0)))
        skipBecauseGoogleFailed(
            `its list of languages never offered "${languageCode}"`
        );
    await languageList.evaluate((list: HTMLSelectElement, code) => {
        list.value = code;
        list.dispatchEvent(new Event("change"));
    }, languageCode);

    if (
        !(await becomesTrue(
            async () => (await countTranslatedText(page.locator("body"))) > 0
        ))
    )
        skipBecauseGoogleFailed(
            `it never translated any of the page's text into "${languageCode}"`
        );
}

/**
 * From now on, change the page as Google Translate does when it translates it, without Google:
 * replace every text node with <font><font>its translation</font></font>, the text nodes already
 * there and every one that appears later, a moment after it appears. A text is translated by
 * `dictionary` when it holds the text, and otherwise stays as it was. Returns at once; the change
 * goes on while the test browses.
 */
export async function imitateGoogleTranslate(
    page: Page,
    languageCode: string,
    dictionary: Record<string, string>
): Promise<void> {
    await page.evaluate(
        ({ languageCode, dictionary }) => {
            const translateTextNode = (node: Text) => {
                const parent = node.parentNode;
                const text = node.nodeValue ?? "";
                if (!parent || text.trim() === "") return;
                const parentName = parent.nodeName;
                if (
                    ["SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA"].includes(
                        parentName
                    )
                )
                    return;
                // The imitation's own <font> elements are already translated.
                if (
                    parentName === "FONT" &&
                    (parent as Element).hasAttribute("data-e2e-translated")
                )
                    return;
                const translation = dictionary[text.trim()] ?? text;
                const outer = document.createElement("font");
                outer.setAttribute("style", "vertical-align: inherit;");
                const inner = document.createElement("font");
                inner.setAttribute("style", "vertical-align: inherit;");
                inner.setAttribute("data-e2e-translated", "");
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
            document.documentElement.lang = languageCode;
            document.documentElement.classList.add("translated-ltr");
            translateUnder(document.body);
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
        },
        { languageCode, dictionary }
    );
}

/**
 * How many pieces of translated text `within` holds: the <font> elements in which Google
 * Translate (or imitateGoogleTranslate) puts a translation. Bloom Library's own pages have no
 * <font> elements.
 */
export function countTranslatedText(within: Locator): Promise<number> {
    return within.locator("font").count();
}

/**
 * Wait until `condition` returns true, for up to kGoogleWaitMs. Returns false when it never
 * does, so that the caller can say what Google failed to do.
 */
async function becomesTrue(
    condition: () => Promise<boolean>
): Promise<boolean> {
    try {
        await expect.poll(condition, { timeout: kGoogleWaitMs }).toBe(true);
        return true;
    } catch {
        return false;
    }
}

function skipBecauseGoogleFailed(what: string): never {
    test.skip(
        true,
        `Google Translate could not translate the page, so this test of the site under Google's ` +
            `real translation cannot run now: ${what}.`
    );
    // test.skip throws to stop the test, so this is never reached.
    throw new Error("test.skip did not stop the test.");
}
