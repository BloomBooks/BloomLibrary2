import { randomUUID } from "node:crypto";
import { expect, test } from "./fixtures";
import type { Page } from "@playwright/test";
import type { DevBooks } from "./fixtures";
import {
    kCollectionEditorBookshelf,
    signInAs,
    TestAccount,
} from "./helpers/account";
import {
    letSiteAskBloomApiAboutPermissions,
    letSiteDeleteBooksThroughBloomApi,
} from "./helpers/bloomApi";
import {
    BookFormat,
    chooseFormatVisibility,
    deleteBookFromItsPage,
    downloadIntoBloomForEditing,
    getFormatChoices,
    getOfferedFormats,
    isBookNotFoundShown,
    isDeleteOffered,
    isMarkedDraft,
    isPermissionNoticeShown,
    markDraft,
    openBookPage,
    openBookPageAsSignedInUser,
    openFormatsPanel,
    tryDownloadingAgain,
    watchLinksHandedToBloom,
} from "./helpers/bookOwnerControls";
import { getAllBookIds, openCollectionPage } from "./helpers/collectionPage";
import { countMadeBooks, HarvestedDevBook } from "./helpers/devBooks";

// What the owner of a book, and a user whom the Bloom API allows to change it, can do on the book's
// page on dev.bloomlibrary.org, and that each change is still so when the page is loaded again and
// shows where the library lists its books. Each test makes its own books on dev (the devBooks
// fixture) and changes only those.
//
// A list here is a topic's page (`/topic:<name>`, a collection that the site makes for any topic),
// with a topic that no other book on dev has, so that it lists only the test's books. Each such
// test also makes a book that stays listed, so that a list without the changed book is one that
// has loaded.

const kAllFormats: BookFormat[] = [
    "pdf",
    "epub",
    "bloomReader",
    "readOnline",
    "shellbook",
];

/** A `show` field in which the harvester made every format and nobody hid one. */
const kEveryFormatOffered = {
    pdf: {},
    epub: { harvester: true },
    bloomReader: { harvester: true },
    readOnline: { harvester: true },
    shellbook: {},
};

function everyFormat(offered: boolean): Record<BookFormat, boolean> {
    return {
        pdf: offered,
        epub: offered,
        bloomReader: offered,
        readOnline: offered,
        shellbook: offered,
    };
}

/** A topic that only this test's books have, and a book on it that the test leaves as it is. */
async function makeTopicWithWitness(
    devBooks: DevBooks,
    filesFrom: HarvestedDevBook
): Promise<{ topic: string; witnessId: string }> {
    const topic = `e2e-owner-${randomUUID()}`;
    const witness = await devBooks.make({
        filesFrom,
        tags: [`topic:${topic}`],
    });
    return { topic, witnessId: witness.id };
}

async function listedOnTopicPage(page: Page, topic: string): Promise<string[]> {
    await openCollectionPage(page, `topic:${topic}`);
    return getAllBookIds(page);
}

test("a collection editor whom the Bloom API allows to change a book sees the permission notice on it, and not on another's book", async ({
    page,
    context,
    devBooks,
}) => {
    await letSiteAskBloomApiAboutPermissions(context);
    const filesFrom = await devBooks.findHarvestedBookWithPdf();
    const onTheirBookshelf = await devBooks.make({
        filesFrom,
        tags: [`bookshelf:${kCollectionEditorBookshelf}`],
    });
    const notOnTheirBookshelf = await devBooks.make({ filesFrom });

    await page.goto("/");
    await signInAs(page, "collectionEditor");

    const answer = await openBookPageAsSignedInUser(page, onTheirBookshelf.id);
    expect(
        answer.reupload,
        "The Bloom API should let the collection editor change a book on their bookshelf"
    ).toBe(true);
    expect(await isPermissionNoticeShown(page)).toBe(true);

    await openBookPageAsSignedInUser(page, notOnTheirBookshelf.id);
    expect(await isPermissionNoticeShown(page)).toBe(false);
});

test("the uploader marks a book a draft, which takes it out of the lists but My Books, and back", async ({
    page,
    devBooks,
}) => {
    const filesFrom = await devBooks.findHarvestedBookWithPdf();
    const { topic, witnessId } = await makeTopicWithWitness(
        devBooks,
        filesFrom
    );
    const book = await devBooks.make({ filesFrom, tags: [`topic:${topic}`] });

    await page.goto("/");
    await signInAs(page, "tester");
    await expect
        .poll(() => listedOnTopicPage(page, topic))
        .toEqual(expect.arrayContaining([book.id, witnessId]));

    await openBookPageAsSignedInUser(page, book.id);
    expect(await isMarkedDraft(page)).toBe(false);
    await markDraft(page, true);

    await openBookPageAsSignedInUser(page, book.id);
    expect(
        await isMarkedDraft(page),
        "The book should still be a draft when its page is loaded again"
    ).toBe(true);
    await expect
        .poll(() => listedOnTopicPage(page, topic))
        .toEqual([witnessId]);
    await openCollectionPage(page, "my-books");
    await expect.poll(() => getAllBookIds(page)).toContain(book.id);

    await openBookPageAsSignedInUser(page, book.id);
    await markDraft(page, false);
    await openBookPageAsSignedInUser(page, book.id);
    expect(
        await isMarkedDraft(page),
        "The book should no longer be a draft when its page is loaded again"
    ).toBe(false);
    await expect
        .poll(() => listedOnTopicPage(page, topic))
        .toEqual(expect.arrayContaining([book.id, witnessId]));
});

test("the uploader hides each of the book's files and shows them again, and the book's page follows", async ({
    page,
    devBooks,
}) => {
    const filesFrom = await devBooks.findHarvestedBookWithPdf();
    const book = await devBooks.make({
        filesFrom,
        show: kEveryFormatOffered,
    });

    await page.goto("/");
    await signInAs(page, "tester");
    await openBookPageAsSignedInUser(page, book.id);
    expect(await getOfferedFormats(page)).toEqual(everyFormat(true));

    for (const [choice, offered] of [
        ["Hide", false],
        ["Show", true],
    ] as const) {
        await openFormatsPanel(page);
        // Each choice changes what the page offers of that format, and of no other.
        const expected = everyFormat(!offered);
        for (const format of kAllFormats) {
            await chooseFormatVisibility(page, format, choice);
            expected[format] = offered;
            await expect
                .poll(() => getOfferedFormats(page), {
                    message: `After "${choice}" for ${format}, the page should offer only the formats that are shown`,
                })
                .toEqual(expected);
        }

        await openBookPageAsSignedInUser(page, book.id);
        await openFormatsPanel(page);
        const choices = await getFormatChoices(page);
        for (const format of kAllFormats)
            expect(
                choices[format]?.choice,
                `The Formats panel should still say "${choice}" for ${format} when the page is loaded again`
            ).toBe(choice);
        // A visitor's page offers the files as the uploader chose.
        await openBookPage(page, book.id);
        expect(await getOfferedFormats(page)).toEqual(everyFormat(offered));
    }
});

test("the uploader sees the formats that the harvester or a moderator hid, and can show one again", async ({
    page,
    devBooks,
}) => {
    const filesFrom = await devBooks.findHarvestedBookWithPdf();
    const book = await devBooks.make({
        filesFrom,
        show: {
            ...kEveryFormatOffered,
            pdf: { librarian: false },
            epub: { harvester: false },
        },
    });

    await page.goto("/");
    await signInAs(page, "tester");
    await openBookPageAsSignedInUser(page, book.id);
    expect(await getOfferedFormats(page)).toEqual({
        ...everyFormat(true),
        pdf: false,
        epub: false,
    });
    await openFormatsPanel(page);
    const choices = await getFormatChoices(page);
    expect(choices.pdf).toEqual({
        choice: "Automatic (Hide)",
        note: 'Bloom staff has determined that this should be "Hide"',
    });
    expect(choices.epub).toEqual({
        choice: "Automatic (Hide)",
        note: 'Our system has guessed that this should be "Hide"',
    });
    expect(choices.readOnline?.choice).toBe("Automatic (Show)");

    await chooseFormatVisibility(page, "pdf", "Show");
    await openBookPage(page, book.id);
    expect(await getOfferedFormats(page)).toEqual({
        ...everyFormat(true),
        epub: false,
    });
});

const kWhoDeletes: {
    role: string;
    account: TestAccount;
    /** The book that the account deletes: one that the ordinary test account uploaded, on the
     * collection editor's bookshelf or not. */
    onBookshelf: boolean;
}[] = [
    { role: "the uploader", account: "tester", onBookshelf: false },
    { role: "a moderator", account: "moderator", onBookshelf: false },
    {
        role: "a collection editor whom the Bloom API allows",
        account: "collectionEditor",
        onBookshelf: true,
    },
];

for (const { role, account, onBookshelf } of kWhoDeletes) {
    test(`${role} deletes a book after confirming, and it is gone from the library`, async ({
        page,
        context,
        devBooks,
    }) => {
        await letSiteAskBloomApiAboutPermissions(context);
        await letSiteDeleteBooksThroughBloomApi(context);
        const filesFrom = await devBooks.findHarvestedBookWithPdf();
        const { topic, witnessId } = await makeTopicWithWitness(
            devBooks,
            filesFrom
        );
        const book = await devBooks.make({
            filesFrom,
            tags: [
                `topic:${topic}`,
                ...(onBookshelf
                    ? [`bookshelf:${kCollectionEditorBookshelf}`]
                    : []),
            ],
        });

        await page.goto("/");
        await signInAs(page, account);
        await openBookPageAsSignedInUser(page, book.id);
        expect(await isDeleteOffered(page), `${role} should see Delete`).toBe(
            true
        );

        await deleteBookFromItsPage(page, false);
        expect(
            await countMadeBooks([book.id]),
            "Cancelling should leave the book on dev"
        ).toBe(1);

        await deleteBookFromItsPage(page, true);
        expect(
            await countMadeBooks([book.id]),
            "The book should be gone from dev"
        ).toBe(0);
        await page.goto(`/book/${book.id}`);
        await expect.poll(() => isBookNotFoundShown(page)).toBe(true);
        await expect
            .poll(() => listedOnTopicPage(page, topic))
            .toEqual([witnessId]);
    });
}

test('"Download into Bloom for editing" and "Try downloading it again" hand the book to Bloom for editing', async ({
    page,
    context,
    devBooks,
}) => {
    await letSiteAskBloomApiAboutPermissions(context);
    const linksHandedToBloom = await watchLinksHandedToBloom(page);
    const filesFrom = await devBooks.findHarvestedBookWithPdf();
    const book = await devBooks.make({ filesFrom });

    await page.goto("/");
    await signInAs(page, "tester");
    await openBookPageAsSignedInUser(page, book.id);
    await downloadIntoBloomForEditing(page);
    await expect.poll(linksHandedToBloom).toHaveLength(1);
    await tryDownloadingAgain(page);
    await expect.poll(linksHandedToBloom).toHaveLength(2);

    // Bloom fetches the book from its folder on S3: the bucket, then the uploader's and the book's
    // folders, as the book's baseUrl names them.
    const folder = decodeURIComponent(
        /^https:\/\/s3\.amazonaws\.com\/(.*?%2f.*?%2f)/i.exec(
            filesFrom.baseUrl
        )![1]
    );
    for (const link of await linksHandedToBloom()) {
        const url = new URL(link);
        expect(`${url.protocol}//${url.host}${url.pathname}`).toBe(
            "bloom://localhost/order"
        );
        expect(Object.fromEntries(url.searchParams)).toEqual({
            orderFile: folder,
            title: book.title,
            minVersion: "6.0",
            forEdit: "true",
            "database-id": book.id,
        });
    }
});
