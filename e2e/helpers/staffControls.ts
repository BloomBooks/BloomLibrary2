import { expect } from "@playwright/test";
import type { Dialog, Locator, Page, Request } from "@playwright/test";

// A book's page as a moderator (Bloom Library's staff) sees it: the box that says "You have staff
// permission on this book", with its Staff Controls (src/components/BookDetail/StaffControlsBox.tsx
// and src/components/Admin/StaffPanel.tsx). There a moderator changes the book's title, summary,
// notes, level, keywords, languages, tags, features, publisher, whether it is a rebrand and whether
// it is hidden from everyone, and asks for a new harvest; nothing reaches the server until Save.
//
// The panel shows only for a moderator, once the site knows who is signed in. Its text fields are
// MUI TextFields without ids, so MUI does not link their labels to their boxes: a field is found
// by the label inside its form control. The Languages, Tags and Features choosers are react-select
// multi choosers inside a form control with a legend.

/** The panel's text fields, by their labels. */
export type StaffTextField =
    | "Title"
    | "Summary"
    | "Notes"
    | "Keywords"
    | "Publisher"
    | "Original Publisher"
    | "Edition";

/** The panel's multi choosers, by their legends. */
export type StaffChooser = "Languages" | "Tags" | "Features";

/** What Staff Controls shows of a book. */
export interface StaffFields {
    title: string;
    summary: string;
    notes: string;
    keywords: string;
    publisher: string;
    /** The Level that is chosen ("1" to "4"), or undefined when none is. */
    level: string | undefined;
    /** Each chip of the chooser, in the order that it shows them. */
    languages: string[];
    tags: string[];
    features: string[];
    rebrand: boolean;
    hiddenFromEveryone: boolean;
    /** The Harvester box's "Status: ..." */
    harvestStatus: string;
}

const kStaffControls = "Staff Controls";
/** The words of the box that the site shows when a moderator follows a link within the site with
 * changes not saved. */
export const kStaffUnsavedChangesMessage = "Please save your changes or Cancel";

function staffControlsHeading(page: Page): Locator {
    return page.getByText(kStaffControls, { exact: true });
}

function textField(page: Page, label: StaffTextField): Locator {
    return (
        page
            .locator(".MuiFormControl-root", {
                has: page.locator("label", {
                    hasText: new RegExp(`^${label}$`),
                }),
            })
            // A multiline field also holds a hidden textarea that MUI measures with.
            .locator("textarea:not([readonly]):not([aria-hidden]), input")
    );
}

function chooser(page: Page, legend: StaffChooser): Locator {
    return page.locator(".MuiFormControl-root", {
        has: page.locator("legend", { hasText: new RegExp(`^${legend}$`) }),
    });
}

/** A chooser's chips' labels: react-select draws a chip as a label followed by a remove button
 * that holds an icon. */
function chipLabels(page: Page, legend: StaffChooser): Locator {
    return chooser(page, legend).locator(
        "div:has(> div:first-child:not(:has(*)) + div:last-child > svg) > div:first-child"
    );
}

function chip(page: Page, legend: StaffChooser, label: string): Locator {
    return chooser(page, legend).locator(
        `div:has(> div:first-child:text-is(${JSON.stringify(
            label
        )}) + div:last-child > svg)`
    );
}

function levelChoices(page: Page): Locator {
    return page.locator("#apLevel").getByRole("radio");
}

function rebrandBox(page: Page): Locator {
    return page.getByRole("checkbox", { name: "Is a Rebrand" });
}

function hideBox(page: Page): Locator {
    return page.getByRole("checkbox", { name: "Hide this Book from Everyone" });
}

function harvestStatus(page: Page): Locator {
    return page.getByText(/^Status: /);
}

function requestHarvestingButton(page: Page): Locator {
    return page.getByRole("button", { name: "Request Harvesting" });
}

function saveButton(page: Page): Locator {
    return page.getByRole("button", { name: "Save", exact: true });
}

function bookIdOfPage(page: Page): string {
    const match = /\/book\/([^/?#]+)/.exec(page.url());
    if (!match) throw new Error(`${page.url()} is not a book's page`);
    return match[1];
}

/**
 * Open a book's page as the signed-in moderator, and return once Staff Controls shows the book
 * (its Title box holds the book's title). Fails when the page shows no Staff Controls.
 */
export async function openStaffControls(
    page: Page,
    bookId: string
): Promise<void> {
    await page.goto(`/book/${bookId}`);
    await expect(
        staffControlsHeading(page),
        "A moderator should see Staff Controls on a book's page"
    ).toBeVisible({ timeout: 30_000 });
    // The panel comes in its own chunk, and fills in once it has the book.
    await expect(textField(page, "Title")).not.toHaveValue("", {
        timeout: 30_000,
    });
}

/** Whether the book's page shows Staff Controls. Call it once the page has applied who is signed
 * in (as openBookPageAsSignedInUser in helpers/bookOwnerControls.ts waits for). */
export async function isStaffControlsShown(page: Page): Promise<boolean> {
    return (await staffControlsHeading(page).count()) > 0;
}

/** Everything that Staff Controls shows of the book. */
export async function getStaffFields(page: Page): Promise<StaffFields> {
    let level: string | undefined;
    for (const radio of await levelChoices(page).all())
        if (await radio.isChecked())
            level = (await radio.getAttribute("value")) ?? undefined;
    return {
        title: await textField(page, "Title").inputValue(),
        summary: await textField(page, "Summary").inputValue(),
        notes: await textField(page, "Notes").inputValue(),
        keywords: await textField(page, "Keywords").inputValue(),
        publisher: await textField(page, "Publisher").inputValue(),
        level,
        languages: await chipLabels(page, "Languages").allInnerTexts(),
        tags: await chipLabels(page, "Tags").allInnerTexts(),
        features: await chipLabels(page, "Features").allInnerTexts(),
        rebrand: await rebrandBox(page).isChecked(),
        hiddenFromEveryone: await hideBox(page).isChecked(),
        harvestStatus: (await harvestStatus(page).innerText()).replace(
            /^Status:\s*/,
            ""
        ),
    };
}

/** Replace what a text field of Staff Controls holds by typing, as a moderator does. */
export async function typeInStaffField(
    page: Page,
    field: StaffTextField,
    text: string
): Promise<void> {
    const box = textField(page, field);
    await box.fill(text);
    await expect(box).toHaveValue(text);
}

/** Choose a Level ("1" to "4"). */
export async function chooseStaffLevel(
    page: Page,
    level: string
): Promise<void> {
    const radio = levelChoices(page).and(
        page.locator(`[value=${JSON.stringify(level)}]`)
    );
    await radio.check();
    await expect(radio).toBeChecked();
}

/** Tick or clear "Is a Rebrand". */
export async function markStaffRebrand(
    page: Page,
    rebrand: boolean
): Promise<void> {
    await rebrandBox(page).setChecked(rebrand);
    await expect(rebrandBox(page)).toBeChecked({ checked: rebrand });
}

/** Tick or clear "Hide this Book from Everyone". */
export async function hideBookFromEveryone(
    page: Page,
    hide: boolean
): Promise<void> {
    await hideBox(page).setChecked(hide);
    await expect(hideBox(page)).toBeChecked({ checked: hide });
}

/** The options that a chooser offers for this text, as its menu lists them. */
async function optionsOffered(page: Page): Promise<string[]> {
    return page
        .locator("[id^='react-select-'][id*='-option-']")
        .allInnerTexts();
}

/**
 * Add a value to a chooser by typing `typed` and picking the option that `option` matches (by
 * default, the option whose label is exactly what was typed). Returns the label of the option
 * picked. Fails, naming what the menu offered, when no option or more than one matches.
 */
export async function addStaffChoice(
    page: Page,
    legend: StaffChooser,
    typed: string,
    option: RegExp = new RegExp(`^${escapeRegExp(typed)}$`)
): Promise<string> {
    await chooser(page, legend).locator("input").fill(typed);
    const matching = page.locator("[id^='react-select-'][id*='-option-']", {
        hasText: option,
    });
    try {
        await expect(matching).toHaveCount(1, { timeout: 10_000 });
    } catch {
        throw new Error(
            `The ${legend} chooser offers no single option like ${option} for "${typed}"; it offers: ${(
                await optionsOffered(page)
            ).join(", ")}`
        );
    }
    const label = await matching.innerText();
    await matching.click();
    await expect(chip(page, legend, label)).toBeVisible();
    return label;
}

function escapeRegExp(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Remove a value from a chooser with its chip's remove button. */
export async function removeStaffChoice(
    page: Page,
    legend: StaffChooser,
    label: string
): Promise<void> {
    await chip(page, legend, label).locator("> div").last().click();
    await expect(chip(page, legend, label)).toHaveCount(0);
}

/** Press "Request Harvesting", and return once the Harvester box says "Requested". */
export async function requestHarvesting(page: Page): Promise<void> {
    await requestHarvestingButton(page).click();
    await expect(harvestStatus(page)).toHaveText("Status: Requested");
}

/** Whether "Request Harvesting" can be pressed. */
export async function isRequestHarvestingEnabled(page: Page): Promise<boolean> {
    return requestHarvestingButton(page).isEnabled();
}

/** Whether Save can be pressed, which it can once something changed. */
export async function isStaffSaveEnabled(page: Page): Promise<boolean> {
    return saveButton(page).isEnabled();
}

function isWriteOfBook(request: Request, bookId: string): boolean {
    return (
        request.method() === "PUT" &&
        new URL(request.url()).pathname.endsWith(`/classes/books/${bookId}`)
    );
}

/**
 * Press Save, and return the fields that the site sent to the parse server once the server has
 * accepted them and Save is greyed out again. Fails when the server refused them.
 */
export async function saveStaffChanges(
    page: Page
): Promise<Record<string, any>> {
    const bookId = bookIdOfPage(page);
    const write = page.waitForRequest((r) => isWriteOfBook(r, bookId), {
        timeout: 30_000,
    });
    await saveButton(page).click();
    const request = await write;
    const response = await request.response();
    expect(
        response?.ok(),
        `The parse server should save the book ${bookId}, but answered ${response?.status()}: ${await response?.text()}`
    ).toBe(true);
    await expect(
        saveButton(page),
        "Save should be greyed out once the changes are saved"
    ).toBeDisabled();
    return request.postDataJSON();
}

/** What happened when the moderator tried to leave the book's page. */
export interface LeavingAttempt {
    /** The message of the box that asked the moderator to stay ("beforeunload" for the browser's
     * own box, whose message no page can set), or undefined when none asked. */
    askedWith: string | undefined;
    /** Whether the page left the book's page. */
    left: boolean;
}

/**
 * Answer the next box that the page shows ("stay" dismisses it, "leave" accepts it) while
 * `action` runs, and return its message, or undefined when no box came. The handler must be in
 * place before the action, since a click that opens a box waits until the box is answered.
 */
async function answeringBox(
    page: Page,
    answer: "stay" | "leave",
    action: (boxAnswered: Promise<void>) => Promise<void>
): Promise<string | undefined> {
    let askedWith: string | undefined;
    let onAnswered = () => {};
    const boxAnswered = new Promise<void>((resolve) => (onAnswered = resolve));
    const handler = async (dialog: Dialog) => {
        askedWith =
            dialog.type() === "beforeunload"
                ? "beforeunload"
                : dialog.message();
        if (answer === "stay") await dialog.dismiss();
        else await dialog.accept();
        onAnswered();
    };
    page.once("dialog", handler);
    try {
        await action(boxAnswered);
    } finally {
        page.off("dialog", handler);
    }
    return askedWith;
}

/**
 * Press the header's logo, a link to the home page within the site, which React Router follows,
 * and answer any box that asks to stay: "stay" dismisses it, "leave" accepts it. Returns what
 * asked, once the page has either left the book's page or stayed on it.
 */
export async function leaveBookPageByHomeLink(
    page: Page,
    answer: "stay" | "leave"
): Promise<LeavingAttempt> {
    const askedWith = await answeringBox(page, answer, async () => {
        await page
            .getByRole("banner")
            .getByRole("link", { name: "Bloom Logo" })
            .click();
    });
    if (askedWith === undefined || answer === "leave") {
        await page.waitForURL((url) => url.pathname === "/", {
            timeout: 30_000,
        });
        return { askedWith, left: true };
    }
    await expect(staffControlsHeading(page)).toBeVisible();
    return { askedWith, left: !/\/book\//.test(page.url()) };
}

/**
 * Reload the book's page, as a moderator does with the browser's Reload, and dismiss any box that
 * asks whether to leave the page. Returns what asked, and whether the page loaded again.
 */
export async function reloadBookPageStayingIfAsked(
    page: Page
): Promise<LeavingAttempt> {
    let reloaded = false;
    const askedWith = await answeringBox(page, "stay", async (boxAnswered) => {
        // A dismissed box cancels the reload, whose promise then never settles in time.
        const reload = page.reload({ timeout: 30_000 }).then(() => {
            reloaded = true;
        });
        reload.catch(() => undefined);
        await Promise.race([reload, boxAnswered]);
    });
    if (askedWith !== undefined)
        await expect(staffControlsHeading(page)).toBeVisible();
    return { askedWith, left: reloaded };
}
