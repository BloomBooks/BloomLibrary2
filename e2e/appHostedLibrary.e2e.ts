import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
    fakeBook,
    fakeCollection,
    fakeLanguage,
    FakeBook,
    FakeLanguage,
} from "./fakeLibrary/data";
import type { FakeLibrary } from "./fakeLibrary/fakeLibrary";
import {
    getAppHostedDownload,
    getAppHostedLanguages,
    getAppHostedNoLanguageMessage,
    getDetailsOnBloomLibraryLink,
    openAppHostedBookPage,
    openAppHostedLanguage,
    openAppHostedLanguagePage,
    openAppHostedLanguages,
    pressAppHostedDownload,
    typeInAppHostedLanguageSearch,
} from "./helpers/appHosted";
import { watchFileDownloads } from "./helpers/bookPage";
import { getAllBookTitles, openBookCard } from "./helpers/collectionPage";

// The library as Bloom Reader shows it in "Get more books" (src/components/appHosted/): the list
// of languages (`/app-hosted-v1/langs`) with the reader's favorite languages first and a search
// box, a language's page, which lists only the books that have a BloomPUB, and a book's page, with
// its Download button and its link to Bloom Library. These are the site's own pages, tested in a
// browser on the fake library, with no phone and no Bloom Reader. The pages that Bloom Reader
// itself draws around them, and what it does with the downloaded file, stay out of these tests.

const english = fakeLanguage("en", "English");
const french = fakeLanguage("fr", "français", { englishName: "French" });
const swahili = fakeLanguage("sw", "Kiswahili", { englishName: "Swahili" });
const tokPisin = fakeLanguage("tpi", "Tok Pisin");
// A language whose usage count the hourly count has set to 0: no book in circulation uses it.
const unused = fakeLanguage("xyz", "Unused Language", { usageCount: 0 });

// The fake library needs a template for the page of a language that has no collection of its own,
// as Contentful's space has.
const languageTemplate = () =>
    fakeCollection({
        urlKey: "[Template Language Collection]",
        label: "$1",
        layout: "by-topic",
        filter: { rebrand: false },
    });

/** A book in `language`, with a BloomPUB, which a reader can download from the app. */
function bookIn(language: FakeLanguage, title: string, fields = {}): FakeBook {
    return fakeBook({
        title,
        languages: [language],
        tags: ["topic:Story Book"],
        fields: { bloomPUBVersion: 1, ...fields },
    });
}

/** Put the language template and `books` in the library. */
function addLibrary(fakeLibrary: FakeLibrary, books: FakeBook[]) {
    fakeLibrary.add({ collections: [languageTemplate()], books });
}

/** The size that the Download button shows for a file of `bytes` bytes. */
const kFileBytes = 1_234_567;
const kFileSize = "1.2MB";

test("the list of languages shows the languages that have books, English first as the favorite of a new reader, and its search narrows them", async ({
    page,
    fakeLibrary,
}) => {
    // The language table lists the languages with the most books first, so each has a different
    // number of books, in the order opposite to the alphabet's.
    addLibrary(fakeLibrary, [
        bookIn(english, "Cat"),
        bookIn(french, "Chat"),
        bookIn(swahili, "Paka"),
        bookIn(swahili, "Mbwa"),
        bookIn(tokPisin, "Pusi"),
        bookIn(tokPisin, "Dok"),
        bookIn(tokPisin, "Pik"),
        bookIn(unused, "Nobody Reads This"),
    ]);

    await openAppHostedLanguages(page);
    // A reader who has downloaded nothing has the language of the site's own text (English, in
    // this browser) as the favorite; the others follow in alphabetical order, whatever their
    // number of books, and the language that no book uses is left out.
    await expect
        .poll(() => getAppHostedLanguages(page))
        .toEqual({
            count: 4,
            favorites: ["en"],
            moreCount: 3,
            others: ["fr", "sw", "tpi"],
        });

    // While the reader types, the favorites are hidden, and the list keeps the languages whose
    // English name, own name or code match.
    await typeInAppHostedLanguageSearch(page, "swa");
    await expect
        .poll(() => getAppHostedLanguages(page))
        .toEqual({
            count: 4,
            favorites: [],
            moreCount: undefined,
            others: ["sw"],
        });
    await typeInAppHostedLanguageSearch(page, "tpi");
    await expect
        .poll(async () => (await getAppHostedLanguages(page)).others)
        .toEqual(["tpi"]);
    await typeInAppHostedLanguageSearch(page, "fran");
    await expect
        .poll(async () => (await getAppHostedLanguages(page)).others)
        .toEqual(["fr"]);
    // English is a favorite, but a search finds it among the rest.
    await typeInAppHostedLanguageSearch(page, "engl");
    await expect
        .poll(async () => (await getAppHostedLanguages(page)).others)
        .toEqual(["en"]);

    await typeInAppHostedLanguageSearch(page, "qqq");
    expect(await getAppHostedNoLanguageMessage(page)).toBe(
        "We could not find any book with languages matching qqq"
    );
});

/** Open the language's page from the list of languages, open the book's card and press its
 * Download, as a reader does. */
async function downloadFromLanguage(
    page: Page,
    language: FakeLanguage,
    book: FakeBook
) {
    await openAppHostedLanguages(page);
    await openAppHostedLanguage(page, language.isoCode);
    await openBookCard(page, book.objectId);
    await pressAppHostedDownload(page);
}

test("the languages that a reader downloaded books from become their favorites, the most recent first, two at a time", async ({
    page,
    fakeLibrary,
}) => {
    const chat = bookIn(french, "Chat");
    const paka = bookIn(swahili, "Paka");
    addLibrary(fakeLibrary, [
        bookIn(english, "Cat"),
        chat,
        paka,
        bookIn(tokPisin, "Pusi"),
    ]);
    const asked = await watchFileDownloads(page, kFileBytes);

    await downloadFromLanguage(page, french, chat);
    expect(asked(), "Download should ask for the French book's file").toEqual([
        expect.stringContaining(`/${chat.objectId}/`),
    ]);
    await openAppHostedLanguages(page);
    // French goes before English, which was the favorite before any download.
    await expect
        .poll(() => getAppHostedLanguages(page))
        .toEqual({
            count: 4,
            favorites: ["fr", "en"],
            moreCount: 2,
            others: ["sw", "tpi"],
        });

    // The page has room for two favorites: Swahili comes first and pushes English back into the
    // rest of the list.
    await downloadFromLanguage(page, swahili, paka);
    await openAppHostedLanguages(page);
    await expect
        .poll(() => getAppHostedLanguages(page))
        .toEqual({
            count: 4,
            favorites: ["sw", "fr"],
            moreCount: 2,
            others: ["en", "tpi"],
        });

    // Another download from a favorite makes it the first again.
    await downloadFromLanguage(page, french, chat);
    await openAppHostedLanguages(page);
    await expect
        .poll(async () => (await getAppHostedLanguages(page)).favorites)
        .toEqual(["fr", "sw"]);
});

test("a language's page in the app lists only its books that have a BloomPUB", async ({
    page,
    fakeLibrary,
}) => {
    addLibrary(fakeLibrary, [
        bookIn(french, "Chat"),
        bookIn(french, "Chien"),
        // The harvester made no BloomPUB of this one.
        bookIn(french, "Sans BloomPUB", { hasBloomPub: false }),
        bookIn(english, "Dog"),
    ]);

    await openAppHostedLanguagePage(page, "fr");
    await expect
        .poll(async () => (await getAllBookTitles(page)).sort())
        .toEqual(["Chat", "Chien"]);
});

test("a book's page in the app offers Download of the BloomPUB, or of the format that ?formats= names, with its size, and a link to the book on BloomLibrary.org outside the app", async ({
    page,
    fakeLibrary,
}) => {
    const chat = bookIn(french, "Le chat", {
        show: {
            readOnline: { harvester: true },
            bloomReader: { harvester: true },
            bloomSource: { harvester: true },
            pdf: { langTag: "fr" },
        },
    });
    // The uploader chose not to offer this one's BloomPUB.
    const hidden = bookIn(french, "Caché", {
        show: {
            readOnline: { harvester: true },
            bloomReader: { harvester: true, user: false },
        },
    });
    addLibrary(fakeLibrary, [chat, hidden]);
    await watchFileDownloads(page, kFileBytes);

    await openAppHostedBookPage(page, "fr", chat.objectId);
    await expect
        .poll(() => getAppHostedDownload(page))
        .toEqual({
            href: expect.stringMatching(
                new RegExp(
                    `/${chat.objectId}/Le%20chat\\.bloompub\\?.*download=1`
                )
            ),
            size: kFileSize,
        });
    // The link opens the same page of the site out of the app's part of it, marked for Bloom
    // Reader to open in the phone's browser.
    expect(await getDetailsOnBloomLibraryLink(page)).toBe(
        new URL(
            `/language:fr/book/${chat.objectId}?lang=fr&external=true`,
            page.url()
        ).toString()
    );

    // An app that asks for the book's source files (the SP App) gets those instead.
    await openAppHostedBookPage(page, "fr", chat.objectId, "bloomSource");
    await expect
        .poll(() => getAppHostedDownload(page))
        .toEqual({
            href: expect.stringMatching(
                new RegExp(
                    `/${chat.objectId}/Le%20chat\\.bloomSource\\?.*download=1`
                )
            ),
            size: kFileSize,
        });

    await openAppHostedBookPage(page, "fr", hidden.objectId);
    expect(await getAppHostedDownload(page)).toBeUndefined();
});
