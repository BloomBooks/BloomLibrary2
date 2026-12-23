import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

// The Bulk Edit page (/bulk), where a moderator changes every book that the grid's filter finds:
// an operation chooser, the chosen operation's panel, and under them the grid of books.
//
// The page offers the panel only to a signed-in moderator; anyone else sees a notice in its place.
// Its action button stays disabled until the moderator ticks the panel's "Arm torpedoes" box,
// gives a value where the operation needs one, and filters the grid down from every book.

/** The page's notices in place of the panel, which the page shows to anyone but a moderator. */
const kNotices = /You must log in to see this page\.|You must be logged in as a moderator to use this page/;

function operationChooser(page: Page): Locator {
    return page.getByTestId("bulk-edit-operation").locator("select");
}

function panel(page: Page): Locator {
    return page.getByTestId("bulk-edit-panel");
}

/** The panel's action button: the only button in the panel. */
function actionButton(page: Page): Locator {
    return panel(page).getByRole("button");
}

/**
 * Open the Bulk Edit page, as a person does by typing its address. With `search`, the page's grid
 * shows only the books that the search finds (`/bulk/:search:<search>`), which is the filter that
 * the operations apply to. Use a facet, such as `copyright:x`: the page understands a facet at
 * once, but a tag in the search only once it has loaded the list of tags.
 *
 * Returns once the page shows what it will show this visitor: the notice for someone who is not
 * signed in; for a signed-in user, the panel or the notice after the site learned from the server
 * whether the user is a moderator (the panel's place shows the moderators' notice until then).
 */
export async function openBulkEditPage(
    page: Page,
    search?: string
): Promise<void> {
    // The site remembers a signed-in user with this cookie, and then asks the server for the user's
    // roles once it has signed in again.
    const signedIn = (await page.context().cookies()).some(
        (c) => c.name === "loggedIn" && c.value === "true"
    );
    const rolesAnswered = signedIn
        ? page.waitForResponse((r) =>
              new URL(r.url()).pathname.endsWith("/roles")
          )
        : undefined;
    await page.goto(search ? `/bulk/:search:${search}` : "/bulk");
    await rolesAnswered;
    await expect(
        panel(page).or(page.getByText(kNotices)),
        "The Bulk Edit page showed neither its panel nor a notice in its place"
    ).toBeVisible();
    if (await panel(page).isVisible())
        // The grid's count shows once the page has its filter, which the panel's checks read.
        await expect(page.getByText(/^\d+ Matching Books$/)).toBeVisible();
}

/** The notice that the page shows in place of the operation's panel, or undefined when it shows the panel. */
export async function getBulkEditNotice(
    page: Page
): Promise<string | undefined> {
    if (await panel(page).isVisible()) return undefined;
    const notice = page.getByText(kNotices);
    return (await notice.innerText()).replace(/-+/g, "").trim();
}

/** Whether the page offers the chooser of operations. */
export async function isBulkEditOperationChooserShown(
    page: Page
): Promise<boolean> {
    return operationChooser(page).isVisible();
}

/** A bulk edit: what a moderator chooses and types in the panel before pressing its button. */
export interface BulkEdit {
    /** The operation's name in the chooser, such as "Publisher" or "Hide Books". */
    operation: string;
    /** What to type in the panel's text box, for an operation that takes a value. */
    value?: string;
    /** The label of a checkbox of the panel to tick, besides arming it, such as "Un-hide selected books". */
    tick?: string;
}

/**
 * Get the panel ready for `edit` without pressing its button: choose the operation, tick the
 * checkbox that it names, tick "Arm torpedoes", and type the value.
 */
export async function prepareBulkEdit(
    page: Page,
    edit: BulkEdit
): Promise<void> {
    const offered = await operationChooser(page)
        .locator("option")
        .allInnerTexts();
    if (!offered.includes(edit.operation))
        throw new Error(
            `The Bulk Edit page offers no operation "${
                edit.operation
            }"; it offers ${offered.join(", ")}.`
        );
    await operationChooser(page).selectOption({ label: edit.operation });
    if (edit.tick) await panel(page).getByLabel(edit.tick).check();
    await panel(page)
        .getByLabel(/Arm torpedoes/)
        .check();
    if (edit.value !== undefined)
        await panel(page).getByRole("textbox").fill(edit.value);
}

/** Whether the panel's action button can be pressed. */
export async function isBulkEditActionEnabled(page: Page): Promise<boolean> {
    return actionButton(page).isEnabled();
}

/** The warning that the panel shows when the grid is not filtered down from every book, if it shows one. */
export async function getBulkEditFilterWarning(
    page: Page
): Promise<string | undefined> {
    const warning = panel(page).getByText(/Filter the target set down/);
    return (await warning.isVisible())
        ? (await warning.innerText()).trim()
        : undefined;
}

/**
 * Run `edit` on every book that the grid's filter finds, as a moderator does: get the panel ready
 * (prepareBulkEdit) and press its button. Returns once the page has finished: it asks the server for
 * the books, changes each one that needs it, and then the button no longer says "Working...".
 */
export async function runBulkEdit(page: Page, edit: BulkEdit): Promise<void> {
    await prepareBulkEdit(page, edit);
    // The text, not innerText, which the button's style shows in capitals.
    const label = (await actionButton(page).textContent()) ?? "";
    // The page asks for the books that the filter finds, by their ids, before it changes them.
    const booksFound = page.waitForResponse(
        (r) =>
            r.request().method() === "GET" &&
            new URL(r.url()).pathname.endsWith("/classes/books") &&
            (new URL(r.url()).searchParams.get("keys") ?? "").startsWith(
                "objectId,title"
            )
    );
    await actionButton(page).click();
    await booksFound;
    await expect(
        actionButton(page),
        `The Bulk Edit page did not finish "${label}"`
    ).toHaveText(label);
}
