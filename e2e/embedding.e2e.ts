import { expect, test } from "./fixtures";
import {
    fakeBook,
    fakeCollection,
    fakeDomainEmbeddingSettings,
    fakeEmbeddingSettings,
    fakeLanguage,
} from "./fakeLibrary/data";
import type { FakeLibrary } from "./fakeLibrary/fakeLibrary";
import { openBookPageEmbedded } from "./helpers/bookPage";
import {
    getAllBookTitles,
    getBreadcrumbs,
    openBookCard,
    openCollectionPage,
} from "./helpers/collectionPage";
import {
    getEmbeddingRefusal,
    isErrorPageShown,
    openEmbeddedLibrary,
} from "./helpers/embedding";
import { openStatsPage } from "./helpers/statsPage";

// The library as another site embeds it in a frame of its own page
// (src/components/Embedding/EmbeddingHost.tsx). A frame shows a collection only when Contentful's
// settings allow it: the settings for the domain that the frame's address names
// (domainEmbeddingSettings, whose collectionUrlKeys are patterns), or else the older settings for
// that one collection ("embed-<urlKey>", embeddingSettings). Embedded, a book's page shows no
// breadcrumbs (BookDetail.tsx), and a collection's statistics and report pages refuse to show
// (Routes.tsx). That an embedded book's page offers no Translate button is checked in
// bookPageButtons.e2e.ts. Every test runs on the fake library.

const english = fakeLanguage("en", "English");

const kAllowedUrlKey = "partner-stories";
const kOtherUrlKey = "staff-picks";
const kPartnerDomain = "partner.example.org";

const allowedCollection = fakeCollection({
    urlKey: kAllowedUrlKey,
    label: "Partner Stories",
    layout: "by-language",
    filter: { tag: `bookshelf:${kAllowedUrlKey}` },
});
const otherCollection = fakeCollection({
    urlKey: kOtherUrlKey,
    label: "Staff Picks",
    layout: "by-language",
    filter: { tag: `bookshelf:${kOtherUrlKey}` },
});
const partnerBook = fakeBook({
    title: "The Partner's Book",
    languages: [english],
    tags: [`bookshelf:${kAllowedUrlKey}`],
});
const staffBook = fakeBook({
    title: "The Staff's Book",
    languages: [english],
    tags: [`bookshelf:${kOtherUrlKey}`],
});

/** Put both collections and their books in the library, with these embedding settings. */
function declareLibrary(
    fakeLibrary: FakeLibrary,
    embeddingSettings: ReturnType<typeof fakeEmbeddingSettings>[]
) {
    fakeLibrary.add({
        collections: [allowedCollection, otherCollection],
        books: [partnerBook, staffBook],
        embeddingSettings,
    });
}

test.describe("a site whose domain's settings allow embedding", () => {
    test("shows the collections that match the settings' patterns, and refuses any other", async ({
        page,
        fakeLibrary,
    }) => {
        declareLibrary(fakeLibrary, [
            fakeDomainEmbeddingSettings({
                domain: kPartnerDomain,
                collectionUrlKeys: "other-collection, PARTNER-*",
            }),
        ]);

        const allowed = await openEmbeddedLibrary(
            page,
            kAllowedUrlKey,
            kPartnerDomain
        );
        expect(await getEmbeddingRefusal(allowed)).toBeUndefined();
        expect(await getAllBookTitles(allowed)).toEqual([partnerBook.title]);

        const refused = await openEmbeddedLibrary(
            page,
            kOtherUrlKey,
            kPartnerDomain
        );
        expect(await getEmbeddingRefusal(refused)).toBe(
            `Embedded is not supported for embed-${kOtherUrlKey}`
        );
        expect(await getAllBookTitles(refused)).toEqual([]);
    });

    test("shows any collection when the settings list none", async ({
        page,
        fakeLibrary,
    }) => {
        declareLibrary(fakeLibrary, [
            fakeDomainEmbeddingSettings({ domain: kPartnerDomain }),
        ]);

        const frame = await openEmbeddedLibrary(
            page,
            kOtherUrlKey,
            kPartnerDomain
        );
        expect(await getEmbeddingRefusal(frame)).toBeUndefined();
        expect(await getAllBookTitles(frame)).toEqual([staffBook.title]);
    });

    test("refuses a site whose address names another domain", async ({
        page,
        fakeLibrary,
    }) => {
        declareLibrary(fakeLibrary, [
            fakeDomainEmbeddingSettings({ domain: kPartnerDomain }),
        ]);

        const frame = await openEmbeddedLibrary(
            page,
            kAllowedUrlKey,
            "stranger.example.org"
        );
        expect(await getEmbeddingRefusal(frame)).toBe(
            `Embedded is not supported for embed-${kAllowedUrlKey}`
        );
    });
});

test.describe("a collection's own embedding settings", () => {
    test("let any site show the collection while they are enabled", async ({
        page,
        fakeLibrary,
    }) => {
        declareLibrary(fakeLibrary, [
            fakeEmbeddingSettings({
                collection: allowedCollection,
                enabled: true,
            }),
        ]);

        const frame = await openEmbeddedLibrary(page, kAllowedUrlKey);
        expect(await getEmbeddingRefusal(frame)).toBeUndefined();
        expect(await getAllBookTitles(frame)).toEqual([partnerBook.title]);
    });

    test("refuse the collection while they are not enabled", async ({
        page,
        fakeLibrary,
    }) => {
        declareLibrary(fakeLibrary, [
            fakeEmbeddingSettings({
                collection: allowedCollection,
                enabled: false,
            }),
        ]);

        const frame = await openEmbeddedLibrary(page, kAllowedUrlKey);
        expect(await getEmbeddingRefusal(frame)).toBe(
            `embed-${kAllowedUrlKey} is not enabled.`
        );
    });

    test("refuse a collection that they do not name", async ({
        page,
        fakeLibrary,
    }) => {
        declareLibrary(fakeLibrary, [
            fakeEmbeddingSettings({
                urlKey: `embed-${kOtherUrlKey}`,
                collection: allowedCollection,
                enabled: true,
            }),
        ]);

        const frame = await openEmbeddedLibrary(page, kOtherUrlKey);
        expect(await getEmbeddingRefusal(frame)).toBe(
            `Mismatch between the embed settings, embed-${kOtherUrlKey} which is for ${kAllowedUrlKey}, and ${kOtherUrlKey}.`
        );
    });

    test("are needed: a collection with no settings is refused", async ({
        page,
        fakeLibrary,
    }) => {
        declareLibrary(fakeLibrary, []);

        const frame = await openEmbeddedLibrary(page, kAllowedUrlKey);
        expect(await getEmbeddingRefusal(frame)).toBe(
            `Embedded is not supported for embed-${kAllowedUrlKey}`
        );
    });
});

test("an embedded book's page shows no breadcrumbs, where the same page outside a frame does", async ({
    page,
    fakeLibrary,
}) => {
    declareLibrary(fakeLibrary, []);
    const bookId = partnerBook.objectId as string;

    await openCollectionPage(page, kAllowedUrlKey);
    await openBookCard(page, bookId);
    expect((await getBreadcrumbs(page)).map((c) => c.label)).toEqual([
        "Home",
        "Partner Stories",
    ]);

    const frame = await openBookPageEmbedded(page, bookId, kAllowedUrlKey);
    expect(await getBreadcrumbs(frame)).toEqual([]);
});

test("a collection's statistics and report pages refuse to show in a frame", async ({
    page,
    fakeLibrary,
}) => {
    declareLibrary(fakeLibrary, [
        fakeEmbeddingSettings({ collection: allowedCollection, enabled: true }),
    ]);

    // Outside a frame, the statistics page shows.
    await openStatsPage(page, kAllowedUrlKey);
    expect(await isErrorPageShown(page)).toBe(false);

    for (const part of ["stats", "report"]) {
        const frame = await openEmbeddedLibrary(
            page,
            `${kAllowedUrlKey}/${part}`
        );
        expect(await isErrorPageShown(frame), part).toBe(true);
    }
});
