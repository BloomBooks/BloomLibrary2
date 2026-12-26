import { randomUUID } from "crypto";
import type { BrowserContext } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
    fakeBanner,
    fakeBook,
    fakeCollection,
    fakeContentfulPage,
    fakeLanguage,
    fakeRichText,
} from "./fakeLibrary/data";
import type { FakeLibrary } from "./fakeLibrary/fakeLibrary";
import {
    getBrowserTabTitle,
    getContentfulPage,
    kReleaseNotesAddress,
    openContentfulPage,
    openLinkInContentfulPage,
    watchVisitsToDocsSite,
} from "./helpers/contentfulPage";
import { getBookPageTitle } from "./helpers/book";
import { getCollectionHeading } from "./helpers/collectionPage";
import { getBanner } from "./helpers/homePage";
import { waitForPlayerToStart } from "./helpers/readView";
import {
    testBookBaseUrl,
    serveTestBook,
    kTestBookShow,
} from "./helpers/harvestedFiles";
import { getPagePath } from "./helpers/searchPage";

// The pages of the site's own content from Contentful (pages/ContentfulPage.tsx), and the old and
// short addresses that take a person to the pages that replaced them (Routes.tsx). Every test runs
// on the fake library and declares the pages that it opens, so that nothing depends on what
// Contentful holds today.

const english = fakeLanguage("en", "English");

/** A page of the site's own content whose label and text name its urlKey. */
function pageNamed(urlKey: string) {
    return fakeContentfulPage({
        urlKey,
        label: `The ${urlKey} page`,
        markdownBody: `What the ${urlKey} page says.`,
    });
}

/** What the page of `urlKey`, as `pageNamed` declares it, shows. */
function shownPageNamed(urlKey: string) {
    return {
        urlKey,
        heading: `The ${urlKey} page`,
        text: `What the ${urlKey} page says.`,
    };
}

test.describe("a page of the site's own content", () => {
    test("shows its label as its heading, its Markdown as its text, and its label in the browser tab's title", async ({
        page,
        fakeLibrary,
    }) => {
        fakeLibrary.add({
            collections: [
                fakeContentfulPage({
                    urlKey: "terms-of-test",
                    label: "Terms of Test",
                    markdownBody:
                        "## Who may test\n\nAnyone who reads **these terms**.",
                }),
            ],
        });
        await openContentfulPage(page, "/page/resources/terms-of-test");
        expect(await getContentfulPage(page)).toEqual({
            urlKey: "terms-of-test",
            heading: "Terms of Test",
            text: "Who may test\nAnyone who reads these terms.",
        });
        await expect
            .poll(() => getBrowserTabTitle(page))
            .toBe("Bloom Library: Terms of Test");
    });

    test("with its title hidden, shows no heading; and with no Markdown, shows its rich text", async ({
        page,
        fakeLibrary,
    }) => {
        fakeLibrary.add({
            collections: [
                fakeContentfulPage({
                    urlKey: "no-heading",
                    label: "No Heading",
                    hideTitle: true,
                    markdownBody: "Only the text shows.",
                }),
                fakeContentfulPage({
                    urlKey: "rich",
                    label: "Rich Text",
                    body: fakeRichText("A rich heading", [
                        "The first paragraph.",
                        "The second paragraph.",
                    ]),
                }),
            ],
        });
        await openContentfulPage(page, "/page/resources/no-heading");
        expect(await getContentfulPage(page)).toEqual({
            urlKey: "no-heading",
            heading: undefined,
            text: "Only the text shows.",
        });
        await expect
            .poll(() => getBrowserTabTitle(page))
            .toBe("Bloom Library: No Heading");

        await openContentfulPage(page, "/page/resources/rich");
        expect(await getContentfulPage(page)).toEqual({
            urlKey: "rich",
            heading: "Rich Text",
            text: "A rich heading\nThe first paragraph.\nThe second paragraph.",
        });
    });

    test("is found by the last part of its address, under any breadcrumbs, and in Contentful's preview", async ({
        page,
        fakeLibrary,
    }) => {
        fakeLibrary.add({ collections: [pageNamed("sponsorship")] });
        for (const address of [
            "/page/sponsorship",
            "/page/resources/sponsorship",
            "/page/resources/more/sponsorship",
            "/_preview/page/sponsorship",
        ]) {
            await openContentfulPage(page, address);
            expect(await getContentfulPage(page), address).toEqual(
                shownPageNamed("sponsorship")
            );
        }
    });

    test("a link in its text to another page of the site opens that page without loading the site again", async ({
        page,
        fakeLibrary,
    }) => {
        fakeLibrary.add({
            collections: [
                fakeContentfulPage({
                    urlKey: "guide",
                    label: "Guide",
                    markdownBody:
                        "Read the [privacy policy](/page/resources/privacy) first.",
                }),
                pageNamed("privacy"),
            ],
        });
        await openContentfulPage(page, "/page/resources/guide");
        expect(await openLinkInContentfulPage(page, "privacy policy")).toEqual({
            reloaded: false,
        });
        expect(getPagePath(page)).toBe("/page/resources/privacy");
        await expect
            .poll(() => getContentfulPage(page))
            .toEqual(shownPageNamed("privacy"));
    });
});

test.describe("an old or short address", () => {
    // Each address, and the urlKey of the Contentful page that it shows at the address that
    // replaced it.
    const kAddressesOfContentPages: [string, string, string][] = [
        ["/download", "/page/resources/downloads", "downloads"],
        ["/downloads", "/page/resources/downloads", "downloads"],
        ["/installers", "/page/resources/downloads", "downloads"],
        ["/about", "/page/resources/about", "about"],
        ["/terms", "/page/termsOfUse", "termsOfUse"],
        ["/support", "/page/resources/support", "support"],
        ["/sponsorship", "/page/resources/sponsorship", "sponsorship"],
        ["/bloom-reader", "/page/resources/bloom-reader", "bloom-reader"],
        [
            "/bloompub-viewer",
            "/page/resources/bloompub-viewer",
            "bloompub-viewer",
        ],
        ["/artofreading", "/page/resources/art-of-reading", "art-of-reading"],
        [
            "/bloom-reader-privacy-policy",
            "/page/resources/bloom-reader-privacy-policy",
            "bloom-reader-privacy-policy",
        ],
        // The old site's addresses, after a #
        ["/#/artofreading", "/page/resources/art-of-reading", "art-of-reading"],
        // The Resources section was once "create".
        ["/page/create/support", "/page/resources/support", "support"],
        [
            "/page/create/page/support",
            "/page/resources/page/support",
            "support",
        ],
    ];

    test("of a page of the site's own content goes to the address that replaced it, which shows that page", async ({
        page,
        fakeLibrary,
    }) => {
        fakeLibrary.add({
            collections: [
                ...new Set(kAddressesOfContentPages.map(([, , key]) => key)),
            ].map(pageNamed),
        });
        for (const [address, replacement, urlKey] of kAddressesOfContentPages) {
            await openContentfulPage(page, address);
            expect(getPagePath(page), address).toBe(replacement);
            expect(await getContentfulPage(page), address).toEqual(
                shownPageNamed(urlKey)
            );
        }
    });

    test("#/terms of the old site shows the Terms of Use at the home page's address", async ({
        page,
        fakeLibrary,
    }) => {
        fakeLibrary.add({ collections: [pageNamed("termsOfUse")] });
        await openContentfulPage(page, "/#/terms");
        expect(getPagePath(page)).toBe("/");
        expect(await getContentfulPage(page)).toEqual(
            shownPageNamed("termsOfUse")
        );
    });

    test("of the old site's book page goes to the book's page, with or without a #", async ({
        page,
        fakeLibrary,
    }) => {
        const book = fakeBook({
            title: "The Old Address",
            languages: [english],
        });
        fakeLibrary.add({ books: [book] });
        for (const address of [
            `/browse/detail/${book.objectId}`,
            `/#/browse/detail/${book.objectId}`,
        ]) {
            await page.goto(address);
            await expect
                .poll(() => getPagePath(page), { message: address })
                .toBe(`/book/${book.objectId}`);
            expect(await getBookPageTitle(page), address).toBe(
                "The Old Address"
            );
        }
    });

    test("of the old site's reader goes to READ of the book", async ({
        page,
        context,
        fakeLibrary,
    }) => {
        const bookId = await addReadableBook(context, fakeLibrary);
        await page.goto(`/readBook/${bookId}`);
        await expect.poll(() => getPagePath(page)).toBe(`/player/${bookId}`);
        await waitForPlayerToStart(page, bookId);
    });

    test("of the old site's lists of books goes to the home page", async ({
        page,
        fakeLibrary,
    }) => {
        declareHomePage(fakeLibrary);
        for (const address of ["/browse", "/landing", "/books"]) {
            await page.goto(address);
            await expect
                .poll(() => getPagePath(page), { message: address })
                .toBe("/");
            await expect
                .poll(() => getBanner(page), { message: address })
                .toMatchObject({ title: kHomeBannerTitle });
        }
    });

    test("of the Resources section, when it was create, goes to the Resources section", async ({
        page,
        fakeLibrary,
    }) => {
        fakeLibrary.add({
            collections: [
                fakeCollection({
                    urlKey: "resources",
                    label: "Resources",
                    layout: "no-books",
                }),
            ],
        });
        await page.goto("/create");
        await expect.poll(() => getPagePath(page)).toBe("/resources");
        await expect.poll(() => getCollectionHeading(page)).toBe("Resources");
    });

    test("of the release notes goes to the release notes on the docs site", async ({
        page,
        fakeLibrary,
    }) => {
        // The fake library answers the site's requests, though the page that it opens has none.
        void fakeLibrary;
        const visited = await watchVisitsToDocsSite(page);
        for (const address of [
            "/release-notes",
            "/resources/release-notes/alpha",
            "/create/release-notes/beta",
        ]) {
            visited.length = 0;
            await page.goto(address);
            await expect
                .poll(() => page.url(), { message: address })
                .toBe(kReleaseNotesAddress);
            expect(visited, address).toEqual([kReleaseNotesAddress]);
        }
    });
});

const kHomeBannerTitle = "Free books in many languages";

/** Put the home page ("root.read" with its banner) in the library. */
function declareHomePage(fakeLibrary: FakeLibrary) {
    const banner = fakeBanner({
        title: kHomeBannerTitle,
        description: "Read them, translate them, share them.",
    });
    fakeLibrary.add({
        collections: [
            fakeCollection({
                urlKey: "root.read",
                label: "Read",
                layout: "no-books",
                banner,
            }),
            banner,
        ],
    });
}

/** Put a book that READ can show in the fake library, and serve its files. Returns its id. */
async function addReadableBook(
    context: BrowserContext,
    fakeLibrary: FakeLibrary
): Promise<string> {
    const bookInstanceId = randomUUID();
    const book = fakeBook({
        titles: { en: "The Cat" },
        languages: [english],
        fields: {
            bookInstanceId,
            baseUrl: testBookBaseUrl(bookInstanceId),
            show: kTestBookShow,
        },
    });
    fakeLibrary.add({ books: [book] });
    await serveTestBook(context, {
        bookInstanceId,
        folder: "bilingual",
        title: "The Cat",
    });
    return book.objectId as string;
}
