import { randomUUID } from "node:crypto";
import type { BrowserContext, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { fakeBook, fakeCollection, fakeLanguage } from "./fakeLibrary/data";
import type { FakeBook } from "./fakeLibrary/data";
import type { FakeLibrary } from "./fakeLibrary/fakeLibrary";
import {
    openBookPageForButtons,
    playDevice,
    pressRead,
} from "./helpers/bookPage";
import { openBookCard, openCollectionPage } from "./helpers/collectionPage";
import {
    kTestBookShow,
    serveTestBook,
    testBookBaseUrl,
} from "./helpers/harvestedFiles";
import {
    getShownPageText,
    goBackFromReadView,
    isFullScreen,
    isPlayerBackButtonOffered,
    isPlayerFullScreenButtonShown,
    openReadViewByAddress,
    pressPlayerBackButton,
} from "./helpers/readView";

// A book's READ view (`/player/<id>`, src/components/ReadBookPage.tsx): which language it shows
// the book in, how a reader leaves it for the book's page, and that it goes full screen on a
// phone. Every test runs on the fake library, with the harvested files of e2e/testBooks/bilingual,
// a book in English (its first language) and French, so that bloom-player really opens it.
//
// The site passes the page's context language (the `?lang=` that a book card on a language's
// page adds to the book's address) on to READ and to the player, which shows the book in that
// language when the book has it. readViewLinks.e2e.ts checks Back after a link inside a book.

const english = fakeLanguage("en", "English");
const french = fakeLanguage("fr", "français", { englishName: "French" });

const kEnglishText = "The cat sleeps in the sun.";
const kFrenchText = "Le chat dort au soleil.";

/** Contentful's template for the page of a language, as the site's own space holds it. */
const languageTemplate = () =>
    fakeCollection({
        urlKey: "[Template Language Collection]",
        label: "$1",
        layout: "by-topic",
        filter: { rebrand: false },
    });

/**
 * Put the bilingual test book in the fake library, with the template of a language's page, and
 * serve its harvested files. Returns the book's id.
 */
async function addBilingualBook(
    context: BrowserContext,
    fakeLibrary: FakeLibrary
): Promise<string> {
    const bookInstanceId = randomUUID();
    const book: FakeBook = fakeBook({
        titles: { en: "The Cat", fr: "Le Chat" },
        languages: [english, french],
        // The site shows no language's page until the tag table holds a tag.
        tags: ["topic:Animal Stories"],
        fields: {
            bookInstanceId,
            baseUrl: testBookBaseUrl(bookInstanceId),
            show: kTestBookShow,
        },
    });
    fakeLibrary.add({ collections: [languageTemplate()], books: [book] });
    await serveTestBook(context, {
        bookInstanceId,
        folder: "bilingual",
        title: "The Cat",
    });
    return book.objectId as string;
}

/** The language that the page's address names (`?lang=`), or null. */
function contextLangOf(page: Page): string | null {
    return new URL(page.url()).searchParams.get("lang");
}

test.describe("the language that READ shows", () => {
    test("READ from a book's card on a language's page shows the book in that language, and Back returns to the book's page in it", async ({
        page,
        context,
        fakeLibrary,
    }) => {
        const bookId = await addBilingualBook(context, fakeLibrary);
        await openCollectionPage(page, "language:fr");
        await openBookCard(page, bookId);

        expect(await pressRead(page)).toEqual({});
        expect(contextLangOf(page)).toBe("fr");
        expect(await getShownPageText(page)).toBe(kFrenchText);

        await goBackFromReadView(page, bookId);
        expect(contextLangOf(page)).toBe("fr");
    });

    test("READ from a book's page with no language in its address shows the book in its first language", async ({
        page,
        context,
        fakeLibrary,
    }) => {
        const bookId = await addBilingualBook(context, fakeLibrary);
        await openBookPageForButtons(page, bookId);

        expect(await pressRead(page)).toEqual({});
        expect(await getShownPageText(page)).toBe(kEnglishText);
    });

    test("READ in a language that the book lacks shows the book in its first language", async ({
        page,
        context,
        fakeLibrary,
    }) => {
        const bookId = await addBilingualBook(context, fakeLibrary);
        await openReadViewByAddress(page, bookId, "sw");

        expect(await getShownPageText(page)).toBe(kEnglishText);
    });
});

test.describe("leaving READ", () => {
    test("Back in the browser returns from READ to the book's page, where the player offers no back button of its own", async ({
        page,
        context,
        fakeLibrary,
    }) => {
        const bookId = await addBilingualBook(context, fakeLibrary);
        await openBookPageForButtons(page, bookId);
        expect(await pressRead(page)).toEqual({});

        expect(await isPlayerBackButtonOffered(page)).toBe(false);
        await goBackFromReadView(page, bookId);
    });

    test("READ opened by its address offers the player's back button, which opens the book's page in the same language", async ({
        page,
        context,
        fakeLibrary,
    }) => {
        const bookId = await addBilingualBook(context, fakeLibrary);
        await openReadViewByAddress(page, bookId, "fr");
        expect(await getShownPageText(page)).toBe(kFrenchText);

        expect(await isPlayerBackButtonOffered(page)).toBe(true);
        await pressPlayerBackButton(page, bookId);
        expect(contextLangOf(page)).toBe("fr");
    });
});

// A phone's screen: narrower than the 450 pixels below which ReadBookPage takes the screen for a
// phone's.
const kPhoneViewport = { width: 412, height: 915 };

test.describe("on a phone", () => {
    test.use({ viewport: kPhoneViewport });
    test.beforeEach(({ page }) => playDevice(page, "androidPhone"));

    test("READ goes full screen, without the player's Full Screen button, and leaving READ ends full screen", async ({
        page,
        context,
        fakeLibrary,
    }) => {
        const bookId = await addBilingualBook(context, fakeLibrary);
        await openBookPageForButtons(page, bookId);
        expect(await pressRead(page)).toEqual({});

        await expect.poll(() => isFullScreen(page)).toBe(true);
        expect(await isPlayerFullScreenButtonShown(page)).toBe(false);

        await goBackFromReadView(page, bookId);
        await expect.poll(() => isFullScreen(page)).toBe(false);
    });
});

test.describe("on a computer with a window as small as a phone's", () => {
    test.use({ viewport: kPhoneViewport });

    test("READ stays in the window, and the player offers its Full Screen button", async ({
        page,
        context,
        fakeLibrary,
    }) => {
        const bookId = await addBilingualBook(context, fakeLibrary);
        await openBookPageForButtons(page, bookId);
        expect(await pressRead(page)).toEqual({});

        expect(await isPlayerFullScreenButtonShown(page)).toBe(true);
        expect(await isFullScreen(page)).toBe(false);
    });
});
