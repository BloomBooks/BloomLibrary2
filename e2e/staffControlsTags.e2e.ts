import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { signInAs } from "./helpers/account";
import {
    addStaffChoice,
    getStaffFields,
    isStaffSaveEnabled,
    openStaffControls,
    removeStaffChoice,
    saveStaffChanges,
} from "./helpers/staffControls";

// Test case 695, "BL-15324 - Staff Controls tag save":
// https://app.notion.com/p/BL-15324-Staff-Controls-tag-save-3f24bb19df1281f7aa9bc630466bf951
//
// A moderator (Bloom Library's staff) who adds or removes a tag under Staff Controls on a book's
// page gets an enabled Save button, and Save writes the book's new tags. BL-15324 was a Save
// button that stayed greyed out after a tag change, because the page drew the staff panel again
// and that reset the panel's "something changed" flag.
//
// Each test makes its own book on dev, owned by the ordinary test account, with one tag. Saving a
// tag that the tag table lacks makes the parse server add it to that table for good, so the tests
// use only topics that dev's tag table already has.

const kTagOnTheBook = "topic:Science";
const kTagToAdd = "topic:Math";

/** Wait until React has drawn whatever the last change leads to (two animation frames). */
async function letPageRedraw(page: Page): Promise<void> {
    await page.evaluate(
        () =>
            new Promise<void>((resolve) =>
                requestAnimationFrame(() =>
                    requestAnimationFrame(() => setTimeout(resolve, 0))
                )
            )
    );
}

const kChanges: {
    change: string;
    tagsAfter: string[];
    make: (page: Page) => Promise<void>;
}[] = [
    {
        change: "removes a tag",
        tagsAfter: [],
        make: (page) => removeStaffChoice(page, "Tags", kTagOnTheBook),
    },
    {
        change: "adds a tag",
        tagsAfter: [kTagOnTheBook, kTagToAdd],
        make: async (page) => {
            await addStaffChoice(page, "Tags", kTagToAdd);
        },
    },
];

for (const { change, tagsAfter, make } of kChanges) {
    test(`[Test Case ID 695] a moderator who ${change} under Staff Controls can save it`, async ({
        page,
        devBooks,
    }) => {
        // The made book borrows a harvested book's fields, its languages among them, which the
        // staff panel's Languages chooser needs, as any book that Bloom uploads has.
        const book = await devBooks.make({
            filesFrom: await devBooks.findHarvestedBookWithPdf(),
            tags: [kTagOnTheBook],
        });

        await page.goto("/");
        await signInAs(page, "moderator");
        await openStaffControls(page, book.id);
        expect((await getStaffFields(page)).tags).toEqual([kTagOnTheBook]);
        expect(
            await isStaffSaveEnabled(page),
            "Save should be disabled before anything changed"
        ).toBe(false);

        await make(page);

        expect(
            await isStaffSaveEnabled(page),
            `Save should be enabled after the moderator ${change}`
        ).toBe(true);
        // BL-15324: drawing the panel again reset its "something changed" flag at once.
        await letPageRedraw(page);
        expect(
            await isStaffSaveEnabled(page),
            `Save should stay enabled after the page redraws`
        ).toBe(true);

        const saved = await saveStaffChanges(page);
        expect(
            [...saved.tags].sort(),
            "Save should send the book's tags as the moderator left them"
        ).toEqual([...tagsAfter].sort());

        // What the server kept: the page, opened again, shows the saved tags.
        await openStaffControls(page, book.id);
        expect(
            (await getStaffFields(page)).tags,
            "After a reload, the book should have exactly the saved tags"
        ).toEqual([...tagsAfter].sort());
    });
}
