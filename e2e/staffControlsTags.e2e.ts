import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { signInAs } from "./helpers/account";
import { DataSource } from "../src/connection/DataSource";
import { parseServerHost } from "./devSite";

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

const kDevParseServerHost = parseServerHost(DataSource.Dev);

/** The Tags chooser in the book page's Staff Controls. */
function tagsChooser(page: Page): Locator {
    return page.locator(".MuiFormControl-root", {
        has: page.locator("legend", { hasText: /^Tags$/ }),
    });
}

/** The tags that the Tags chooser shows on the book, as react-select's chips. */
function tagChip(page: Page, tag: string): Locator {
    return tagsChooser(page).locator(
        `div:has(> div:text-is(${JSON.stringify(tag)}))`
    );
}

function saveButton(page: Page): Locator {
    return page.getByRole("button", { name: "Save", exact: true });
}

/** Open the book's page and wait for the moderator's Staff Controls to show its tags. */
async function openStaffControls(page: Page, bookId: string): Promise<void> {
    await page.goto(`/book/${bookId}`);
    await expect(
        page.getByText("Staff Controls"),
        "A moderator should see Staff Controls on a book's page"
    ).toBeVisible({ timeout: 30_000 });
    await expect(tagChip(page, kTagOnTheBook)).toBeVisible({
        timeout: 30_000,
    });
}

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
        make: async (page) => {
            // react-select's chip is the tag's label followed by its remove button.
            await tagChip(page, kTagOnTheBook).locator("> div").last().click();
            await expect(tagChip(page, kTagOnTheBook)).toHaveCount(0);
        },
    },
    {
        change: "adds a tag",
        tagsAfter: [kTagOnTheBook, kTagToAdd],
        make: async (page) => {
            await tagsChooser(page).locator("input").fill(kTagToAdd);
            await page
                .locator("[id^='react-select-'][id*='-option-']", {
                    hasText: new RegExp(`^${kTagToAdd}$`),
                })
                .click();
            await expect(tagChip(page, kTagToAdd)).toBeVisible();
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
        await expect(
            saveButton(page),
            "Save should be disabled before anything changed"
        ).toBeDisabled();

        await make(page);

        await expect(
            saveButton(page),
            `Save should be enabled after the moderator ${change}`
        ).toBeEnabled();
        // BL-15324: drawing the panel again reset its "something changed" flag at once.
        await letPageRedraw(page);
        await expect(
            saveButton(page),
            `Save should stay enabled after the page redraws`
        ).toBeEnabled();

        const saveRequest = page.waitForRequest(
            (request) =>
                request.method() === "PUT" &&
                new URL(request.url()).hostname === kDevParseServerHost &&
                request.url().endsWith(`/classes/books/${book.id}`)
        );
        await saveButton(page).click();
        const request = await saveRequest;
        const response = await request.response();
        expect(
            response?.ok(),
            `dev's parse server should accept the saved book: ${await response?.text()}`
        ).toBe(true);
        expect(
            [...request.postDataJSON().tags].sort(),
            "Save should send the book's tags as the moderator left them"
        ).toEqual([...tagsAfter].sort());
        await expect(
            saveButton(page),
            "Save should be disabled once the change is saved"
        ).toBeDisabled();

        // What the server kept: the page, opened again, shows the saved tags.
        await openStaffControlsWithTags(page, book, tagsAfter);
    });
}

/** Open the book's page again and check that Staff Controls shows exactly these tags. */
async function openStaffControlsWithTags(
    page: Page,
    book: { id: string; title: string },
    tags: string[]
): Promise<void> {
    await page.goto(`/book/${book.id}`);
    await expect(page.getByText("Staff Controls")).toBeVisible({
        timeout: 30_000,
    });
    // The panel's Title box shows the book's title once the panel has the book, tags included.
    // (MUI's TextField links its label to its box only when it has an id, which this one lacks.)
    const titleBox = page
        .locator(".MuiFormControl-root", {
            has: page.locator("label", { hasText: /^Title$/ }),
        })
        .locator("textarea:not([readonly]):not([aria-hidden])");
    await expect(titleBox).toHaveValue(book.title, { timeout: 30_000 });
    // Every chip's label, in the chooser's (sorted) order: a chip is a label followed by a remove
    // button that holds an icon.
    const chipLabels = tagsChooser(page).locator(
        "div:has(> div:first-child:not(:has(*)) + div:last-child > svg) > div:first-child"
    );
    await expect(
        chipLabels,
        "After a reload, the book should have exactly the saved tags"
    ).toHaveText([...tags].sort());
}
