import { expect, test } from "./fixtures";
import {
    fakeBook,
    fakeCollection,
    fakeLanguage,
    FakeBookOptions,
    ReadingStatsRow,
} from "./fakeLibrary/data";
import { isBookNotFoundShown } from "./helpers/bookOwnerControls";
import {
    formatDateAsPage,
    getBookPageFeatures,
    getBookPageHeader,
    getBookPageMetadata,
    getBookPageNotices,
    getBookPageStats,
    isDraftStampShown,
    openBookPageByAddress,
    openMayBeTranslations,
} from "./helpers/bookPage";
import { getAllBookIds } from "./helpers/collectionPage";

// What a book's page shows of the book (src/components/BookDetail/BookDetail.tsx,
// BookDetailHeaderGroup.tsx, MetadataGroup.tsx, FeaturesGroup.tsx, BookStats.tsx and the harvest
// notices): its title in the context language, edition, summary, thumbnail and languages, the link
// to the books that may be its translations, its metadata and related books, its features, its
// reading statistics, what it says while the harvester works or after it failed, the DRAFT stamp,
// and what the page says for a book that does not exist. Every test runs on the fake library, since
// all of this is what the page works out from the book's record and the answers to its questions.

const english = fakeLanguage("en", "English");
const french = fakeLanguage("fr", "français", { englishName: "French" });

const kHour = 60 * 60 * 1000;

/** A Parse date `msAgo` milliseconds before now. */
function parseDateAgo(msAgo: number) {
    return { __type: "Date", iso: new Date(Date.now() - msAgo).toISOString() };
}

test.describe("the top of a book's page", () => {
    test("shows the book's title, edition, summary and thumbnail, and each of its languages as a link to its page", async ({
        page,
        fakeLibrary,
    }) => {
        const book = fakeBook({
            title: "The Cat Who Sang",
            languages: [english, french],
            edition: "second edition",
            fields: { summary: "A cat learns to sing in two languages." },
        });
        fakeLibrary.add({ books: [book] });

        await openBookPageByAddress(page, book.objectId);

        const header = await getBookPageHeader(page);
        expect(header.title).toBe("The Cat Who Sang");
        expect(header.edition).toBe("second edition");
        expect(header.summary).toBe("A cat learns to sing in two languages.");
        // The thumbnail comes from the book's own folder.
        expect(header.thumbnail).toContain(book.objectId);
        expect(header.thumbnail).toMatch(/thumbnail-\d+\.png/);
        expect(header.languages).toEqual([
            { name: "English", path: "/language:en" },
            { name: "French (français)", path: "/language:fr" },
        ]);
        expect(header.pictureBook).toBe(false);
    });

    test('a book with no language says "Picture Book (no text)" and shows no edition', async ({
        page,
        fakeLibrary,
    }) => {
        const book = fakeBook({ title: "Pictures Only", languages: [] });
        fakeLibrary.add({ books: [book] });

        await openBookPageByAddress(page, book.objectId);

        const header = await getBookPageHeader(page);
        expect(header.pictureBook).toBe(true);
        expect(header.languages).toEqual([]);
        expect(header.edition).toBeUndefined();
    });

    test("the title is the one in the language of ?lang=, and the record's title when the book has no title in that language", async ({
        page,
        fakeLibrary,
    }) => {
        const book = fakeBook({
            title: "The Record's Title",
            titles: { en: "The Dog", fr: "Le Chien" },
            languages: [english, french],
        });
        fakeLibrary.add({ books: [book] });

        await openBookPageByAddress(page, book.objectId, "fr");
        expect((await getBookPageHeader(page)).title).toBe("Le Chien");

        await openBookPageByAddress(page, book.objectId, "en");
        expect((await getBookPageHeader(page)).title).toBe("The Dog");

        await openBookPageByAddress(page, book.objectId, "de");
        expect((await getBookPageHeader(page)).title).toBe(
            "The Record's Title"
        );

        await openBookPageByAddress(page, book.objectId);
        expect((await getBookPageHeader(page)).title).toBe(
            "The Record's Title"
        );
    });

    test('"N books that may be translations" counts the other books with the same images, and opens a page of them', async ({
        page,
        fakeLibrary,
    }) => {
        const kImages = "same-pictures-hash";
        const sameImages = (title: string, language = english) =>
            fakeBook({
                title,
                languages: [language],
                bookHashFromImages: kImages,
                // The site shows no book by language until the tag table holds a tag.
                tags: ["topic:Science"],
            });
        // Each in a language of its own, since the page that lists them shows one of the books with
        // the same images in each language.
        const original = sameImages("Moon");
        const translations = [
            sameImages("Lune", french),
            sameImages("Luna", fakeLanguage("es", "español")),
        ];
        const unrelated = fakeBook({ title: "Sun", languages: [english] });
        fakeLibrary.add({
            books: [original, ...translations, unrelated],
            // The page of books that share a hash, as Contentful declares it.
            collections: [
                fakeCollection({
                    urlKey: "[Template Bookhash Collection]",
                    label: "Matching books",
                    layout: "by-language",
                }),
            ],
        });

        await openBookPageByAddress(page, unrelated.objectId);
        expect((await getBookPageHeader(page)).translations).toBeUndefined();

        await openBookPageByAddress(page, original.objectId);
        expect((await getBookPageHeader(page)).translations).toEqual({
            text: "2 books that may be translations",
            path: `/bookHash:${kImages}`,
        });

        await openMayBeTranslations(page);
        await expect
            .poll(async () => (await getAllBookIds(page)).sort())
            .toEqual([original, ...translations].map((b) => b.objectId).sort());
    });
});

test.describe("the metadata of a book's page", () => {
    test("shows level, pages, copyright, a Creative Commons license as a link, first upload and update, the uploader's email in part, tags, keywords as search links and where an imported book came from", async ({
        page,
        fakeLibrary,
    }) => {
        const kCreated = "2024-03-05T10:00:00.000Z";
        const kUpdated = "2025-07-20T10:00:00.000Z";
        const book = fakeBook({
            title: "Rain",
            languages: [english],
            pageCount: 12,
            uploader: "rain-maker@example.org",
            tags: [
                "level:2",
                "topic:Animal Stories",
                "region:Africa",
                "bookshelf:some-shelf",
                "system:Incoming",
            ],
            fields: {
                copyright: "Copyright © 2024, Rain Makers",
                license: "cc-by-nc",
                keywords: ["rain", "clouds"],
                importedBookSourceUrl:
                    "https://storyweaver.org.in/stories/1234-rain",
                createdAt: kCreated,
                lastUploaded: { __type: "Date", iso: kUpdated },
            },
        });
        fakeLibrary.add({ books: [book] });

        await openBookPageByAddress(page, book.objectId);

        const metadata = await getBookPageMetadata(page);
        expect(metadata.lines).toEqual([
            "Level 2",
            "12 pages",
            "Copyright © 2024, Rain Makers",
            "License: cc-by-nc",
            `First uploaded ${await formatDateAsPage(
                page,
                kCreated
            )} by rain-maker@...`,
            `Updated on ${await formatDateAsPage(page, kUpdated)}`,
            "Imported from storyweaver.org.in",
        ]);
        expect(metadata.license).toEqual({
            text: "cc-by-nc",
            href: "https://creativecommons.org/licenses/by-nc/4.0/",
        });
        expect(metadata.importedFrom).toEqual({
            host: "storyweaver.org.in",
            href: "https://storyweaver.org.in/stories/1234-rain",
        });
        // Only topics and regions are shown, not the tags that the library uses for itself.
        expect(metadata.tags).toBe("Animal Stories, Africa");
        expect(metadata.keywords).toEqual([
            { text: "rain", path: "/:search:rain" },
            { text: "clouds", path: "/:search:clouds" },
        ]);
    });

    test('a book whose license asks for permission says "Ask the copyright holder", and one never updated shows one upload line', async ({
        page,
        fakeLibrary,
    }) => {
        const book = fakeBook({
            title: "Wind",
            languages: [english],
            uploader: "windy@example.org",
            fields: { license: "ask", copyright: "Copyright © 2023, Windy" },
        });
        fakeLibrary.add({ books: [book] });

        await openBookPageByAddress(page, book.objectId);

        const metadata = await getBookPageMetadata(page);
        expect(metadata.license).toEqual({
            text: "Ask the copyright holder",
            href: undefined,
        });
        const uploaded = await formatDateAsPage(page, book.createdAt as string);
        expect(metadata.lines).toEqual([
            "8 pages",
            "Copyright © 2023, Windy",
            "License: Ask the copyright holder",
            `Uploaded ${uploaded} by windy@...`,
        ]);
        expect(metadata.importedFrom).toBeUndefined();
        expect(metadata.keywords).toEqual([]);
        expect(metadata.relatedBooks).toEqual([]);
    });

    test("lists the related books that the record names as links, leaving out those out of circulation", async ({
        page,
        fakeLibrary,
    }) => {
        const book = fakeBook({ title: "Seeds", languages: [english] });
        const related = fakeBook({ title: "Graines", languages: [french] });
        const removed = fakeBook({
            title: "Seeds (removed)",
            languages: [english],
            fields: { inCirculation: false },
        });
        const other = fakeBook({ title: "Stones", languages: [english] });
        fakeLibrary.add({
            books: [book, related, removed, other],
            relatedBooks: [[book, related, removed]],
        });

        await openBookPageByAddress(page, book.objectId);
        expect((await getBookPageMetadata(page)).relatedBooks).toEqual([
            { title: "Graines", path: `/book/${related.objectId}` },
        ]);

        await openBookPageByAddress(page, other.objectId);
        expect((await getBookPageMetadata(page)).relatedBooks).toEqual([]);
    });
});

test("the Features icons mark the features that the book has", async ({
    page,
    fakeLibrary,
}) => {
    const book = fakeBook({
        title: "Sing Along",
        languages: [english],
        features: ["talkingBook", "talkingBook:en", "activity"],
    });
    fakeLibrary.add({ books: [book] });

    await openBookPageByAddress(page, book.objectId);

    const features = await getBookPageFeatures(page);
    expect(features.filter((f) => f.present).map((f) => f.name)).toEqual([
        "Talking Book",
        "Interactive Activity",
    ]);
    // The others are there too, greyed, so that each still leads to its books.
    expect(features.filter((f) => !f.present).map((f) => f.name)).toEqual(
        expect.arrayContaining(["Motion Book", "Sign Language"])
    );
    expect(features.find((f) => f.name === "Talking Book")?.path).toBe(
        "/talking-books"
    );
});

test.describe("the reading statistics of a book's page", () => {
    const statsRow = (stats: Partial<ReadingStatsRow>): ReadingStatsRow => ({
        bookid: "",
        totalreads: 0,
        totaldownloads: 0,
        shelldownloads: 0,
        devicecount: 0,
        libraryviews: 0,
        ...stats,
    });

    test("names the reads, devices and downloads for translation that the book has", async ({
        page,
        fakeLibrary,
    }) => {
        const book = fakeBook({ title: "Counted", languages: [english] });
        fakeLibrary.add({
            books: [book],
            readingStats: {
                book: [
                    statsRow({
                        totalreads: 12,
                        devicecount: 3,
                        shelldownloads: 5,
                    }),
                ],
            },
        });

        await openBookPageByAddress(page, book.objectId);
        expect(await getBookPageStats(page)).toBe(
            "12 reads, 3 devices, 5 downloads for translation"
        );
    });

    test("leaves out the numbers that are zero", async ({
        page,
        fakeLibrary,
    }) => {
        const book = fakeBook({ title: "Few Readers", languages: [english] });
        fakeLibrary.add({
            books: [book],
            readingStats: {
                book: [statsRow({ totalreads: 7, shelldownloads: 1 })],
            },
        });
        await openBookPageByAddress(page, book.objectId);
        expect(await getBookPageStats(page)).toBe(
            "7 reads, 1 downloads for translation"
        );
    });

    test("shows nothing for a book that the statistics do not know", async ({
        page,
        fakeLibrary,
    }) => {
        const book = fakeBook({ title: "Unread", languages: [english] });
        fakeLibrary.add({ books: [book] });
        await openBookPageByAddress(page, book.objectId);
        expect(await getBookPageStats(page)).toBe("");
    });
});

test.describe("the notices about a book's harvest", () => {
    const harvestedBook = (options: Partial<FakeBookOptions>) =>
        fakeBook({ title: "Harvested", languages: [english], ...options });

    test("a harvested book shows no notice", async ({ page, fakeLibrary }) => {
        const book = harvestedBook({});
        fakeLibrary.add({ books: [book] });
        await openBookPageByAddress(page, book.objectId);
        expect(await getBookPageNotices(page)).toEqual([]);
    });

    test("a book uploaded within the hour, not harvested yet, says that it will be processed soon", async ({
        page,
        fakeLibrary,
    }) => {
        for (const harvestState of ["New", "InProgress"]) {
            const book = harvestedBook({
                fields: {
                    harvestState,
                    lastUploaded: parseDateAgo(10 * 60 * 1000),
                },
            });
            fakeLibrary.add({ books: [book] });
            await openBookPageByAddress(page, book.objectId);
            expect(await getBookPageNotices(page), harvestState).toEqual([
                "This book has recently arrived in the Bloom Library and should be processed soon. Please check back in a few minutes.",
            ]);
        }
    });

    test("a book uploaded hours ago and not harvested yet says that the server is having problems, and how long it has been", async ({
        page,
        fakeLibrary,
    }) => {
        const book = harvestedBook({
            fields: {
                harvestState: "New",
                lastUploaded: parseDateAgo(3 * kHour + 5 * 60 * 1000),
            },
        });
        fakeLibrary.add({ books: [book] });
        await openBookPageByAddress(page, book.objectId);
        expect(await getBookPageNotices(page)).toEqual([
            "We apologize for the inconvenience, but our server seems to be having problems processing newly uploaded books. (3 hours since upload)",
        ]);
    });

    test("a book whose harvest failed says so", async ({
        page,
        fakeLibrary,
    }) => {
        const book = harvestedBook({ fields: { harvestState: "Failed" } });
        fakeLibrary.add({ books: [book] });
        await openBookPageByAddress(page, book.objectId);
        expect(await getBookPageNotices(page)).toEqual([
            "Our server encountered a problem while processing this book. The developers have been notified.",
        ]);
    });

    test("a book with fonts that are not known to be open names them", async ({
        page,
        fakeLibrary,
    }) => {
        const book = harvestedBook({
            fields: {
                harvestState: "Failed",
                harvestLog: [
                    "InvalidFont - Comic Sans MS",
                    "InvalidFont - Wingdings",
                ],
            },
        });
        fakeLibrary.add({ books: [book] });
        await openBookPageByAddress(page, book.objectId);
        // The notice about the fonts takes the place of the one about a failed harvest.
        expect(await getBookPageNotices(page)).toEqual([
            "We cannot fully present this book because it uses one or more fonts that are not known to be free and open-licensed. Therefore, the PDF and source files are all we are allowed to distribute. Please try to replace these fonts with ones that have open licenses: Comic Sans MS, Wingdings.",
        ]);
    });
});

test("a draft book shows the DRAFT stamp, and another book does not", async ({
    page,
    fakeLibrary,
}) => {
    const draft = fakeBook({
        title: "Unfinished",
        languages: [english],
        fields: { draft: true },
    });
    const finished = fakeBook({ title: "Finished", languages: [english] });
    fakeLibrary.add({ books: [draft, finished] });

    await openBookPageByAddress(page, draft.objectId);
    expect(await isDraftStampShown(page)).toBe(true);

    await openBookPageByAddress(page, finished.objectId);
    expect(await isDraftStampShown(page)).toBe(false);
});

test("a book that does not exist shows a message in place of a book's page", async ({
    page,
    fakeLibrary,
}) => {
    fakeLibrary.add({
        books: [fakeBook({ title: "Another", languages: [english] })],
    });
    await openBookPageByAddress(page, "NoSuchBook0");
    expect(await isBookNotFoundShown(page)).toBe(true);
    expect(await getBookPageNotices(page)).toEqual([]);
});
