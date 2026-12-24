import { randomUUID } from "node:crypto";
import type { BrowserContext, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { fakeBook, fakeLanguage, FakeBook } from "./fakeLibrary/data";
import type { FakeLibrary } from "./fakeLibrary/fakeLibrary";
import { watchLinksHandedToBloom } from "./helpers/bookOwnerControls";
import {
    getBookPageButtons,
    getDownloadTooltip,
    goPastDownloadToBloomDialogs,
    openBookPageEmbedded,
    openBookPageForButtons,
    placeVisitorInCountry,
    pressDownload,
    pressRead,
    pressTranslate,
    watchFileDownloads,
} from "./helpers/bookPage";
import { serveTestBook, testBookBaseUrl } from "./helpers/harvestedFiles";

// The buttons of a book's page (src/components/BookDetail/BookDetailHeaderGroup.tsx,
// DownloadsGroup.tsx, DownloadToBloomButton.tsx): which of READ, Translate (or "Get this
// Template"), the phone's READ OFFLINE and Get Bloom Reader, and the PDF, ePUB and BloomPUB
// downloads the page offers for a book's record and for the device, what each does when pressed,
// and how a limit to one country refuses them. Every test runs on the fake library, since all of
// this is what the page works out from the book's record. bookPageDownloadsOnDev.e2e.ts downloads
// the files from dev's own server.

const english = fakeLanguage("en", "English");
const kTitle = "The Cat";
/** The name of the book's files: the folder of testBookBaseUrl, whose space S3 writes as "+". */
const kFileName = "Test%20Book";

/** The record's `show` field for a book whose harvester made every format, ePUB included. */
const kEveryFormatShown = {
    readOnline: { harvester: true },
    bloomReader: { harvester: true },
    epub: { harvester: true },
    pdf: { langTag: "en" },
};

/** A harvested book whose files the test serves (serveTestBook), so that READ really opens it. */
function harvestedBook(fields: Record<string, unknown> = {}): FakeBook {
    const bookInstanceId = randomUUID();
    return fakeBook({
        title: kTitle,
        languages: [english],
        fields: {
            bookInstanceId,
            baseUrl: testBookBaseUrl(bookInstanceId),
            bloomPUBVersion: 1,
            show: kEveryFormatShown,
            ...fields,
        },
    });
}

/** Put the books in the fake library, serve their files, and open the first one's page. */
async function openPageOf(
    page: Page,
    context: BrowserContext,
    fakeLibrary: FakeLibrary,
    ...books: FakeBook[]
): Promise<void> {
    fakeLibrary.add({ books });
    for (const book of books)
        await serveTestBook(context, {
            bookInstanceId: book.bookInstanceId as string,
            folder: "links",
            title: kTitle,
        });
    await openBookPageForButtons(page, books[0].objectId as string);
}

const kEveryDownloadOffered = {
    pdf: "offered",
    epub: "offered",
    bloomReader: "offered",
} as const;

test.describe("on a computer", () => {
    test("a harvested book offers READ, Translate and every download, and READ opens it in the player", async ({
        page,
        context,
        fakeLibrary,
    }) => {
        const book = harvestedBook();
        await openPageOf(page, context, fakeLibrary, book);

        expect(await getBookPageButtons(page)).toEqual({
            read: true,
            readOffline: false,
            getBloomReader: false,
            translate: true,
            getTemplate: false,
            downloads: kEveryDownloadOffered,
        });

        expect(await pressRead(page)).toEqual({});
        expect(page.url()).toContain(`/player/${book.objectId}`);
    });

    for (const [why, fields] of [
        [
            "the harvester decided against its web version",
            {
                show: {
                    ...kEveryFormatShown,
                    readOnline: { harvester: false },
                },
            },
        ],
        [
            "its uploader hid it",
            {
                show: {
                    ...kEveryFormatShown,
                    readOnline: { harvester: true, user: false },
                },
            },
        ],
        [
            "a moderator hid it",
            {
                show: {
                    ...kEveryFormatShown,
                    readOnline: { harvester: true, librarian: false },
                },
            },
        ],
        [
            "the harvester made no web version",
            { show: { ...kEveryFormatShown, readOnline: undefined } },
        ],
        ["its harvest failed", { harvestState: "Failed" }],
        ["it waits for a new harvest", { harvestState: "Updated" }],
    ] as const) {
        test(`READ is not offered when ${why}`, async ({
            page,
            context,
            fakeLibrary,
        }) => {
            await openPageOf(page, context, fakeLibrary, harvestedBook(fields));

            expect((await getBookPageButtons(page)).read).toBe(false);
        });
    }

    test("each download asks for the book's file under its name, with a space for the uploaded name's +", async ({
        page,
        context,
        fakeLibrary,
    }) => {
        const book = harvestedBook();
        await openPageOf(page, context, fakeLibrary, book);
        const asked = await watchFileDownloads(page);

        for (const format of ["pdf", "epub", "bloomReader"] as const)
            expect(await pressDownload(page, format)).toEqual({});

        const paths = asked().map((url) => new URL(url).pathname);
        expect(paths).toEqual([
            // The PDF that Bloom uploaded, from the upload bucket.
            `/v1/fs/dev-upload/${book.objectId}/${kFileName}.pdf`,
            // The harvester's ePUB and BloomPUB, from the harvest bucket.
            `/v1/fs/dev-harvest/${book.objectId}/epub/${kFileName}.epub`,
            `/v1/fs/dev-harvest/${book.objectId}/${kFileName}.bloompub`,
        ]);
    });

    for (const { why, fields, format, tooltip } of [
        {
            why: "its uploader hid the PDF",
            fields: {
                show: {
                    ...kEveryFormatShown,
                    pdf: { langTag: "en", user: false },
                },
            },
            format: "pdf",
            tooltip:
                "This format has been hidden by the person who uploaded this book.",
        },
        {
            why: "a moderator hid the ePUB",
            fields: {
                show: {
                    ...kEveryFormatShown,
                    epub: { harvester: true, librarian: false },
                },
            },
            format: "epub",
            tooltip: "This format has been hidden by a site moderator.",
        },
        {
            why: "the harvester decided against the BloomPUB",
            fields: {
                show: {
                    ...kEveryFormatShown,
                    bloomReader: { harvester: false },
                },
            },
            format: "bloomReader",
            tooltip:
                "Our system was not confident about scaling the book to this format.",
        },
        {
            why: "the library does not have the ePUB",
            fields: {
                show: {
                    ...kEveryFormatShown,
                    epub: { harvester: true, exists: false },
                },
            },
            format: "epub",
            tooltip: "BloomLibrary does not have the book in this format.",
        },
        {
            why: "its harvest failed",
            fields: { harvestState: "Failed" },
            format: "epub",
            tooltip:
                "Our system ran into a problem while trying to generate this format.",
        },
        {
            why: "it waits for a new harvest",
            fields: { harvestState: "Updated" },
            format: "bloomReader",
            tooltip: "Our system has not yet generated this format.",
        },
    ] as const) {
        test(`a download is disabled, saying why, when ${why}`, async ({
            page,
            context,
            fakeLibrary,
        }) => {
            await openPageOf(page, context, fakeLibrary, harvestedBook(fields));

            expect((await getBookPageButtons(page)).downloads[format]).toBe(
                "disabled"
            );
            expect(await getDownloadTooltip(page, format)).toBe(tooltip);
        });
    }

    test("Translate asks whether Bloom is installed, then hands the book to Bloom with the oldest Bloom that can take it", async ({
        page,
        context,
        fakeLibrary,
    }) => {
        const book = harvestedBook();
        const linksHandedToBloom = await watchLinksHandedToBloom(page);
        await openPageOf(page, context, fakeLibrary, book);

        expect(await pressTranslate(page)).toEqual({});
        const asked = await goPastDownloadToBloomDialogs(page);

        expect(asked).toContain(
            "You need to have Bloom already installed on your computer."
        );
        const links = await linksHandedToBloom();
        expect(links).toHaveLength(1);
        const link = new URL(links[0]);
        expect(`${link.protocol}//${link.host}${link.pathname}`).toBe(
            "bloom://localhost/order"
        );
        expect(Object.fromEntries(link.searchParams)).toEqual({
            orderFile: `BloomLibraryBooks-Sandbox/bloomlibrary2-e2e/${book.bookInstanceId}/`,
            title: kTitle,
            minVersion: "4.8",
        });
    });

    test("Translate is not offered when the uploader hid the shellbook", async ({
        page,
        context,
        fakeLibrary,
    }) => {
        await openPageOf(
            page,
            context,
            fakeLibrary,
            harvestedBook({
                show: { ...kEveryFormatShown, shellbook: { user: false } },
            })
        );

        expect((await getBookPageButtons(page)).translate).toBe(false);
    });

    test("Translate is not offered on a page that another site embeds", async ({
        page,
        context,
        fakeLibrary,
    }) => {
        const book = harvestedBook();
        fakeLibrary.add({ books: [book] });

        const frame = await openBookPageEmbedded(page, book.objectId as string);

        const buttons = await getBookPageButtons(frame);
        expect(buttons.translate).toBe(false);
        expect(buttons.read).toBe(true);
    });

    test("a template offers Get this Template in place of Translate, which hands it to Bloom", async ({
        page,
        context,
        fakeLibrary,
    }) => {
        const linksHandedToBloom = await watchLinksHandedToBloom(page);
        await openPageOf(
            page,
            context,
            fakeLibrary,
            harvestedBook({ suitableForMakingShells: true })
        );

        const buttons = await getBookPageButtons(page);
        expect(buttons.getTemplate).toBe(true);
        expect(buttons.translate).toBe(false);

        expect(await pressTranslate(page)).toEqual({});
        await goPastDownloadToBloomDialogs(page);
        expect(await linksHandedToBloom()).toHaveLength(1);
    });
});

// Chrome on an Android phone, and Safari on an iPhone. The page reads the user agent as it loads.
const kAndroidPhone =
    "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";
const kIPhone =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

test.describe("on an Android phone", () => {
    test.use({
        userAgent: kAndroidPhone,
        viewport: { width: 412, height: 915 },
    });

    test("a harvested book offers READ OFFLINE and Get Bloom Reader in place of the BloomPUB download, and no Translate", async ({
        page,
        context,
        fakeLibrary,
    }) => {
        await openPageOf(page, context, fakeLibrary, harvestedBook());

        expect(await getBookPageButtons(page)).toEqual({
            read: true,
            readOffline: true,
            getBloomReader: true,
            translate: false,
            getTemplate: false,
            downloads: {
                pdf: "offered",
                epub: "offered",
                bloomReader: "hidden",
            },
        });
    });

    test("a book without a BloomPUB to download offers neither, and hides the files that nobody decided to show", async ({
        page,
        context,
        fakeLibrary,
    }) => {
        await openPageOf(
            page,
            context,
            fakeLibrary,
            harvestedBook({
                show: {
                    readOnline: { harvester: true },
                    bloomReader: { harvester: false },
                    pdf: { langTag: "en", user: false },
                    // The harvester made no ePUB.
                },
            })
        );

        expect(await getBookPageButtons(page)).toEqual({
            read: true,
            readOffline: false,
            getBloomReader: false,
            translate: false,
            getTemplate: false,
            downloads: { pdf: "hidden", epub: "hidden", bloomReader: "hidden" },
        });
    });

    test("a book whose harvest is not done offers no READ OFFLINE", async ({
        page,
        context,
        fakeLibrary,
    }) => {
        await openPageOf(
            page,
            context,
            fakeLibrary,
            harvestedBook({ harvestState: "Updated" })
        );

        const buttons = await getBookPageButtons(page);
        expect(buttons.readOffline).toBe(false);
        expect(buttons.getBloomReader).toBe(false);
    });
});

test.describe("on an iPhone", () => {
    test.use({ userAgent: kIPhone, viewport: { width: 390, height: 844 } });

    test("a harvested book offers neither READ OFFLINE nor Get Bloom Reader, no BloomPUB, and no Translate", async ({
        page,
        context,
        fakeLibrary,
    }) => {
        await openPageOf(page, context, fakeLibrary, harvestedBook());

        expect(await getBookPageButtons(page)).toEqual({
            read: true,
            readOffline: false,
            getBloomReader: false,
            translate: false,
            getTemplate: false,
            downloads: {
                pdf: "offered",
                epub: "offered",
                bloomReader: "hidden",
            },
        });
    });
});

// A limit to one country, as Bloom's upload writes it in the record's internetLimits. The site
// asks a service where the visitor is; placeVisitorInCountry decides that, and answers the site's
// question for the country's name.
const kLimitCountry = { code: "KE", name: "Kenya" };
const kCountryNames = { [kLimitCountry.code]: kLimitCountry.name };

type Limit = "viewContentsInAnyWay" | "downloadAnything" | "downloadShell";

function bookLimitedTo(limit: Limit): FakeBook {
    return harvestedBook({
        internetLimits: { [limit]: { countryCode: kLimitCountry.code } },
    });
}

/** Press READ, the PDF download and Translate, each on the book's page opened afresh, and return
 * what came of each: the alert's words, or "allowed". */
async function pressEachAction(
    page: Page,
    bookId: string
): Promise<Record<"read" | "pdf" | "translate", string>> {
    const outcome = (result: { refused?: string }) =>
        result.refused ?? "allowed";
    await watchFileDownloads(page);
    await openBookPageForButtons(page, bookId);
    const pdf = outcome(await pressDownload(page, "pdf"));
    await openBookPageForButtons(page, bookId);
    const translate = outcome(await pressTranslate(page));
    await openBookPageForButtons(page, bookId);
    const read = outcome(await pressRead(page));
    return { read, pdf, translate };
}

const kRefusals = {
    read: `Sorry, the uploader of this book has restricted reading it to ${kLimitCountry.name}`,
    pdf: `Sorry, the uploader of this book has restricted downloading it to ${kLimitCountry.name}`,
    translate: `Sorry, the uploader of this book has restricted shellbook download to ${kLimitCountry.name}`,
};

test.describe("a book limited to one country", () => {
    for (const { limit, refused } of [
        {
            limit: "viewContentsInAnyWay",
            refused: ["read", "pdf", "translate"],
        },
        { limit: "downloadAnything", refused: ["pdf", "translate"] },
        { limit: "downloadShell", refused: ["translate"] },
    ] as { limit: Limit; refused: string[] }[]) {
        test(`outside that country, a limit on ${limit} refuses ${refused.join(
            ", "
        )}, naming the country`, async ({ page, context, fakeLibrary }) => {
            const book = bookLimitedTo(limit);
            fakeLibrary.add({ books: [book] });
            await serveTestBook(context, {
                bookInstanceId: book.bookInstanceId as string,
                folder: "links",
                title: kTitle,
            });
            await placeVisitorInCountry(page, "US", kCountryNames);

            const outcomes = await pressEachAction(
                page,
                book.objectId as string
            );

            expect(outcomes).toEqual({
                read: refused.includes("read") ? kRefusals.read : "allowed",
                pdf: refused.includes("pdf") ? kRefusals.pdf : "allowed",
                translate: kRefusals.translate,
            });
        });
    }

    test("inside that country, every action is allowed", async ({
        page,
        context,
        fakeLibrary,
    }) => {
        const book = bookLimitedTo("viewContentsInAnyWay");
        fakeLibrary.add({ books: [book] });
        await serveTestBook(context, {
            bookInstanceId: book.bookInstanceId as string,
            folder: "links",
            title: kTitle,
        });
        await placeVisitorInCountry(page, kLimitCountry.code, kCountryNames);

        expect(await pressEachAction(page, book.objectId as string)).toEqual({
            read: "allowed",
            pdf: "allowed",
            translate: "allowed",
        });
    });
});

// The site asks restcountries.eu for the country's name, and that service is gone, so outside the
// country the page does nothing at all (BL-17632). The tests above answer the name themselves.
test.fixme(
    "outside that country, the refusal names the country with the site's own name lookup (BL-17632)",
    async ({ page, context, fakeLibrary }) => {
        const book = bookLimitedTo("viewContentsInAnyWay");
        fakeLibrary.add({ books: [book] });
        await serveTestBook(context, {
            bookInstanceId: book.bookInstanceId as string,
            folder: "links",
            title: kTitle,
        });
        await placeVisitorInCountry(page, "US");
        await openBookPageForButtons(page, book.objectId as string);

        expect(await pressRead(page)).toEqual({ refused: kRefusals.read });
    }
);
