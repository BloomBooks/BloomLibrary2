import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import type { DevBooks } from "./fixtures";
import { signInAs, signOut } from "./helpers/account";
import {
    isPermissionNoticeShown,
    openBookPage,
    openBookPageAsSignedInUser,
} from "./helpers/bookOwnerControls";
import { getAllBookIds, openCollectionPage } from "./helpers/collectionPage";
import { HarvestedDevBook, readDevBookHarvest } from "./helpers/devBooks";
import {
    addStaffChoice,
    chooseStaffLevel,
    getStaffFields,
    hideBookFromEveryone,
    isRequestHarvestingEnabled,
    isStaffControlsShown,
    isStaffSaveEnabled,
    kStaffUnsavedChangesMessage,
    leaveBookPageByHomeLink,
    markStaffRebrand,
    openStaffControls,
    reloadBookPageStayingIfAsked,
    removeStaffChoice,
    requestHarvesting,
    saveStaffChanges,
    typeInStaffField,
} from "./helpers/staffControls";

// What a moderator (Bloom Library's staff) can do with a book under Staff Controls on its page on
// dev.bloomlibrary.org, and that Save keeps each change when the page is loaded again. Each test
// makes its own books on dev, owned by the ordinary test account (the devBooks fixture), and
// changes only those.
//
// A list here is a topic's page (`/topic:<name>`, a collection that the site makes for any topic),
// with a topic that no other book on dev has, so that it lists only the test's books; the test
// also makes a book on it that stays listed, so that a list without the changed book is one that
// has loaded.

/** A topic that only this test's books have, and a book on it that the test leaves as it is. */
async function makeTopicWithWitness(
    devBooks: DevBooks,
    filesFrom: HarvestedDevBook
): Promise<{ topic: string; witnessId: string }> {
    const topic = `e2e-staff-${randomUUID()}`;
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

test("only a moderator sees Staff Controls on a book's page", async ({
    page,
    devBooks,
}) => {
    const book = await devBooks.make({
        filesFrom: await devBooks.findHarvestedBookWithPdf(),
    });

    await openBookPage(page, book.id);
    expect(
        await isStaffControlsShown(page),
        "A visitor should not see Staff Controls"
    ).toBe(false);

    await signInAs(page, "tester");
    await openBookPageAsSignedInUser(page, book.id);
    // The owner's own box shows once the page knows who is signed in.
    expect(await isPermissionNoticeShown(page)).toBe(true);
    expect(
        await isStaffControlsShown(page),
        "The book's uploader, who is no moderator, should not see Staff Controls"
    ).toBe(false);

    await signOut(page);
    await signInAs(page, "moderator");
    await openStaffControls(page, book.id);
});

const kChanged = {
    title: "E2E test book retitled by a moderator",
    summary: "A summary that a moderator wrote.",
    notes: "A note that a moderator left.",
    keywords: "e2ekeyword Moderated",
    publisher: "E2E Test Publisher",
};
// The made book borrows a harvested book's languages, features and level, which differ from book
// to book. So the test adds a language and a feature that the book lacks, and chooses a level that
// it does not have. The languages are in dev's language table, and the features are the ones that
// the Features chooser offers, so saving them adds nothing to dev's tables.
const kLanguageCodes = ["fr", "es", "tpi", "sw"];
const kFeatures = ["motion", "activity"];

test("a moderator changes each of a book's fields under Staff Controls, and Save keeps them", async ({
    page,
    devBooks,
}) => {
    const book = await devBooks.make({
        filesFrom: await devBooks.findHarvestedBookWithPdf(),
    });

    await page.goto("/");
    await signInAs(page, "moderator");
    await openStaffControls(page, book.id);
    const before = await getStaffFields(page);
    expect(before.rebrand).toBe(false);
    const levelToChoose = before.level === "3" ? "2" : "3";
    const languageToAdd = kLanguageCodes.find(
        (code) => !before.languages.some((l) => l.endsWith(` (${code})`))
    )!;
    const featureToAdd = kFeatures.find((f) => !before.features.includes(f));
    // A book that has every feature that the chooser offers loses one instead.
    const featuresAfter = featureToAdd
        ? [...before.features, featureToAdd].sort()
        : before.features.filter((f) => f !== kFeatures[0]);
    expect(await isStaffSaveEnabled(page)).toBe(false);

    await typeInStaffField(page, "Title", kChanged.title);
    await typeInStaffField(page, "Summary", kChanged.summary);
    await typeInStaffField(page, "Notes", kChanged.notes);
    await typeInStaffField(page, "Keywords", kChanged.keywords);
    await typeInStaffField(page, "Publisher", kChanged.publisher);
    await chooseStaffLevel(page, levelToChoose);
    const addedLanguage = await addStaffChoice(
        page,
        "Languages",
        `(${languageToAdd})`,
        new RegExp(` \\(${languageToAdd}\\)$`)
    );
    if (featureToAdd) await addStaffChoice(page, "Features", featureToAdd);
    else await removeStaffChoice(page, "Features", kFeatures[0]);
    await markStaffRebrand(page, true);
    expect(
        await isStaffSaveEnabled(page),
        "Save should be enabled once something changed"
    ).toBe(true);

    const saved = await saveStaffChanges(page);
    expect(saved.title).toBe(kChanged.title);
    expect(saved.keywords).toEqual(["e2ekeyword", "Moderated"]);
    expect(saved.tags).toContain(`level:${levelToChoose}`);

    await openStaffControls(page, book.id);
    const after = await getStaffFields(page);
    expect(
        after,
        "When the page is loaded again, Staff Controls should show every change that was saved"
    ).toEqual({
        ...before,
        title: kChanged.title,
        summary: kChanged.summary,
        notes: kChanged.notes,
        keywords: kChanged.keywords,
        publisher: kChanged.publisher,
        level: levelToChoose,
        languages: [...before.languages, addedLanguage],
        features: featuresAfter,
        rebrand: true,
    });
});

test('"Hide this Book from Everyone" takes the book out of every list but My Books, and clearing it brings it back', async ({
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
    await signInAs(page, "moderator");
    await expect
        .poll(() => listedOnTopicPage(page, topic))
        .toEqual(expect.arrayContaining([book.id, witnessId]));

    await openStaffControls(page, book.id);
    expect((await getStaffFields(page)).hiddenFromEveryone).toBe(false);
    await hideBookFromEveryone(page, true);
    expect((await saveStaffChanges(page)).inCirculation).toBe(false);
    await openStaffControls(page, book.id);
    expect(
        (await getStaffFields(page)).hiddenFromEveryone,
        "The book should still be hidden when its page is loaded again"
    ).toBe(true);
    await expect
        .poll(() => listedOnTopicPage(page, topic))
        .toEqual([witnessId]);

    // Its uploader still finds it in My Books.
    await signOut(page);
    await signInAs(page, "tester");
    await openCollectionPage(page, "my-books");
    await expect.poll(() => getAllBookIds(page)).toContain(book.id);

    await signOut(page);
    await signInAs(page, "moderator");
    await openStaffControls(page, book.id);
    await hideBookFromEveryone(page, false);
    expect((await saveStaffChanges(page)).inCirculation).toBe(true);
    await openStaffControls(page, book.id);
    expect(
        (await getStaffFields(page)).hiddenFromEveryone,
        "The book should no longer be hidden when its page is loaded again"
    ).toBe(false);
    await expect
        .poll(() => listedOnTopicPage(page, topic))
        .toEqual(expect.arrayContaining([book.id, witnessId]));
});

test("a moderator asks for a book to be harvested again, and Save keeps the request", async ({
    page,
    devBooks,
}) => {
    // Dev's harvester takes every book in circulation whose harvest was requested, so this book
    // is out of circulation: the harvester leaves it alone, and the request stays as it was saved.
    const book = await devBooks.make({
        filesFrom: await devBooks.findHarvestedBookWithPdf(),
        inCirculation: false,
    });

    const harvestBefore = await readDevBookHarvest(book.id);

    await page.goto("/");
    await signInAs(page, "moderator");
    await openStaffControls(page, book.id);
    expect((await getStaffFields(page)).harvestStatus).toBe("Done");
    expect(await isRequestHarvestingEnabled(page)).toBe(true);

    await requestHarvesting(page);
    expect(
        await isRequestHarvestingEnabled(page),
        "Request Harvesting should be greyed out once the harvest is requested"
    ).toBe(false);
    expect(
        await isStaffSaveEnabled(page),
        "Requesting a harvest should enable Save, since nothing is saved until then"
    ).toBe(true);
    expect(
        (await readDevBookHarvest(book.id)).harvestState,
        "Nothing should reach the server before Save"
    ).toBe("Done");

    const saved = await saveStaffChanges(page);
    expect(saved.harvestState).toBe("Requested");
    expect(
        saved.inCirculation,
        "Save should leave the book out of circulation, out of dev's harvester's reach"
    ).toBe(false);

    await openStaffControls(page, book.id);
    expect(
        (await getStaffFields(page)).harvestStatus,
        "The harvest should still be requested when the page is loaded again"
    ).toBe("Requested");
    expect(await isRequestHarvestingEnabled(page)).toBe(false);
    // Dev's harvester did not take it: it would have marked the book InProgress, with the time it
    // started, and then Done or Failed, with its own version.
    expect(
        await readDevBookHarvest(book.id),
        "Dev's harvester should have left the book alone"
    ).toEqual({ ...harvestBefore, harvestState: "Requested" });
});

test("leaving the page with changes not saved asks the moderator to save or cancel them", async ({
    page,
    devBooks,
}) => {
    const book = await devBooks.make({
        filesFrom: await devBooks.findHarvestedBookWithPdf(),
    });
    const kUnsavedSummary = "A summary that is not saved yet.";

    await page.goto("/");
    await signInAs(page, "moderator");
    await openStaffControls(page, book.id);
    await typeInStaffField(page, "Summary", kUnsavedSummary);

    // A link within the site: the site's own box asks, and the moderator stays with the change.
    const byLink = await leaveBookPageByHomeLink(page, "stay");
    expect(byLink).toEqual({
        askedWith: kStaffUnsavedChangesMessage,
        left: false,
    });
    expect((await getStaffFields(page)).summary).toBe(kUnsavedSummary);

    // Loading the page again: the browser asks whether to leave.
    const byReload = await reloadBookPageStayingIfAsked(page);
    expect(byReload).toEqual({ askedWith: "beforeunload", left: false });
    expect((await getStaffFields(page)).summary).toBe(kUnsavedSummary);

    // Answering the site's box with OK leaves without saving.
    expect(await leaveBookPageByHomeLink(page, "leave")).toEqual({
        askedWith: kStaffUnsavedChangesMessage,
        left: true,
    });
    await openStaffControls(page, book.id);
    expect(
        (await getStaffFields(page)).summary,
        "Leaving should not have saved the change"
    ).not.toBe(kUnsavedSummary);

    // Once the change is saved, nothing asks.
    await typeInStaffField(page, "Summary", kUnsavedSummary);
    await saveStaffChanges(page);
    expect(await leaveBookPageByHomeLink(page, "stay")).toEqual({
        askedWith: undefined,
        left: true,
    });
});
