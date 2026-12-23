import { expect } from "@playwright/test";
import type { Locator, Page, Response } from "@playwright/test";

// A book's page as its owner sees it: the box that says "You have permission to modify this book",
// with the Draft check box, the Formats panel (which of the book's files the page offers), the
// "Download into Bloom for editing" button and Delete (src/components/BookDetail/
// BookOwnerControlsBox.tsx); and what the page then offers anybody: READ, the button that hands the
// book to Bloom to translate, and the PDF, ePUB and BloomPUB downloads.
//
// The box shows for the book's uploader, a moderator, or a user whom the Bloom API allows to change
// the book. The site asks the API once it knows who is signed in, and the API refuses to answer the
// suite's site unless the test lets the question through (letSiteAskBloomApiAboutPermissions in
// helpers/bloomApi.ts).

const kPermissionNotice = "You have permission to modify this book";

/** The files that the Formats panel lets an owner hide or show, as the record's `show` field
 * names them. */
export type BookFormat =
    | "pdf"
    | "epub"
    | "bloomReader"
    | "readOnline"
    | "shellbook";

/** The choices of a format in the Formats panel; "Automatic" follows the harvester's or a
 * moderator's decision. */
export type FormatChoice = "Automatic" | "Show" | "Hide";

/** What the Formats panel shows for one format: the choice as its box reads ("Hide",
 * "Automatic (Show)"), and the note under it, such as who decided an automatic choice. */
export interface FormatChoiceShown {
    choice: string;
    note: string;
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

function isWriteOfBook(response: Response, bookId: string): boolean {
    return (
        response.request().method() === "PUT" &&
        new URL(response.url()).pathname.endsWith(`/classes/books/${bookId}`)
    );
}

function bookIdOfPage(page: Page): string {
    const match = /\/book\/([^/?#]+)/.exec(page.url());
    if (!match) throw new Error(`${page.url()} is not a book's page`);
    return match[1];
}

/** Wait for the site's write of the book that the page shows, which a change in the owner's box
 * sends, and fail when the parse server refused it. */
async function waitForBookWrite(
    page: Page,
    change: () => Promise<void>
): Promise<void> {
    const bookId = bookIdOfPage(page);
    const write = page.waitForResponse((r) => isWriteOfBook(r, bookId), {
        timeout: 30_000,
    });
    await change();
    const response = await write;
    expect(
        response.ok(),
        `The parse server should save the change to the book ${bookId}, but answered ${response.status()}: ${await response.text()}`
    ).toBe(true);
}

/**
 * Open a book's page as the signed-in user, and return once it shows the book and has applied the
 * Bloom API's answer about what the user may do with it. Returns that answer: an empty one when
 * the API did not answer the page.
 */
export async function openBookPageAsSignedInUser(
    page: Page,
    bookId: string
): Promise<Record<string, unknown>> {
    // The question fails when the test did not let it through to the API (helpers/bloomApi.ts).
    const permissionsQuestion = page.waitForRequest(
        (request) =>
            request.url().includes(`/books/${bookId}:permissions`) &&
            request.method() === "GET",
        { timeout: 30_000 }
    );
    await page.goto(`/book/${bookId}`);
    const answer = await (await permissionsQuestion).response();
    await expect(page.locator("h1").first()).toBeVisible({ timeout: 30_000 });
    await letPageRedraw(page);
    return answer?.ok() ? await answer.json() : {};
}

/**
 * Open a book's page as a visitor or as anybody whose rights do not matter to the test, and return
 * once it shows the book's title and buttons.
 */
export async function openBookPage(page: Page, bookId: string): Promise<void> {
    await page.goto(`/book/${bookId}`);
    await expect(page.locator("h1").first()).toBeVisible({ timeout: 30_000 });
    // The download icons come with the book's record, after its title.
    await expect(page.getByTestId("download-pdf")).toBeVisible({
        timeout: 30_000,
    });
    await letPageRedraw(page);
}

/** Whether the page shows "You have permission to modify this book". Call it after
 * openBookPageAsSignedInUser, which waits for the answer that decides it. */
export async function isPermissionNoticeShown(page: Page): Promise<boolean> {
    return (
        (await page.getByRole("heading", { name: kPermissionNotice }).count()) >
        0
    );
}

function draftCheckBox(page: Page): Locator {
    return page.getByRole("checkbox", {
        name: /Do not show this book to the public yet/,
    });
}

/** Whether the owner's Draft check box is ticked. */
export async function isMarkedDraft(page: Page): Promise<boolean> {
    await expect(draftCheckBox(page)).toBeVisible({ timeout: 30_000 });
    return draftCheckBox(page).isChecked();
}

/** Tick or untick the owner's Draft check box, as the book's uploader does, and return when the
 * parse server has saved the change. */
export async function markDraft(page: Page, draft: boolean): Promise<void> {
    const box = draftCheckBox(page);
    await expect(box).toBeVisible({ timeout: 30_000 });
    if ((await box.isChecked()) === draft)
        throw new Error(
            `The book is already ${draft ? "" : "not "}marked a draft.`
        );
    await waitForBookWrite(page, () => box.click());
    await expect(box).toBeChecked({ checked: draft });
}

/** Open the Formats panel ("Which Format Buttons to Show for this Book"), and return when it
 * lists the formats. */
export async function openFormatsPanel(page: Page): Promise<void> {
    await page
        .getByRole("button", {
            name: "Which Format Buttons to Show for this Book",
        })
        .click({ timeout: 30_000 });
    await expect(
        page.locator("[data-testid^='format-choice-']").first()
    ).toBeVisible();
}

function formatChoiceRow(page: Page, format: BookFormat): Locator {
    return page.getByTestId(`format-choice-${format}`);
}

/** What the open Formats panel shows for each format that it lists. */
export async function getFormatChoices(
    page: Page
): Promise<Partial<Record<BookFormat, FormatChoiceShown>>> {
    const result: Partial<Record<BookFormat, FormatChoiceShown>> = {};
    for (const row of await page
        .locator("[data-testid^='format-choice-']")
        .all()) {
        const format = (await row.getAttribute("data-testid"))!.replace(
            "format-choice-",
            ""
        ) as BookFormat;
        result[format] = {
            // MUI's Select shows its value in a div with the role of a button.
            choice: (await row.getByRole("button").last().innerText()).trim(),
            note: (
                await row.locator(".MuiFormHelperText-root").innerText()
            ).trim(),
        };
    }
    return result;
}

/** Choose whether the page offers a format, in the open Formats panel, and return when the parse
 * server has saved the choice. */
export async function chooseFormatVisibility(
    page: Page,
    format: BookFormat,
    choice: FormatChoice
): Promise<void> {
    const row = formatChoiceRow(page, format);
    if ((await row.count()) === 0)
        throw new Error(
            `The Formats panel lists no ${format}; it lists ${Object.keys(
                await getFormatChoices(page)
            ).join(", ")}`
        );
    await row.getByRole("button").last().click();
    const option = page
        .getByRole("listbox")
        .getByRole("option", { name: new RegExp(`^${choice}`) });
    await waitForBookWrite(page, () => option.click());
    await expect(page.getByRole("listbox")).toHaveCount(0);
}

/** Which of the book's files the page offers to anybody who opens it: READ, the button that hands
 * the book to Bloom to translate (the shellbook), and the PDF, ePUB and BloomPUB downloads, each of
 * which the page shows greyed out, with nothing to click, when the book does not offer it. */
export async function getOfferedFormats(
    page: Page
): Promise<Record<BookFormat, boolean>> {
    const downloadOffered = async (format: BookFormat) => {
        const icon = page.getByTestId(`download-${format}`);
        if ((await icon.count()) === 0) return false;
        // An icon that offers nothing keeps the default pointer.
        return (
            (await icon.evaluate((e) => getComputedStyle(e).cursor)) ===
            "pointer"
        );
    };
    // The open Formats panel shows a READ button of its own, beside the READ choice.
    const countOutsideFormatsPanel = (buttons: Locator) =>
        buttons.evaluateAll(
            (elements) =>
                elements.filter(
                    (e) => !e.closest("[data-testid^='format-choice-']")
                ).length
        );
    return {
        readOnline:
            (await countOutsideFormatsPanel(
                page.getByRole("button", { name: /^READ/ })
            )) > 0,
        shellbook:
            (await countOutsideFormatsPanel(
                page.getByRole("button", { name: /Translate into .*language/ })
            )) > 0,
        pdf: await downloadOffered("pdf"),
        epub: await downloadOffered("epub"),
        bloomReader: await downloadOffered("bloomReader"),
    };
}

/** Whether the owner's box offers Delete. */
export async function isDeleteOffered(page: Page): Promise<boolean> {
    return (
        (await page
            .getByRole("button", { name: "Delete", exact: true })
            .count()) > 0
    );
}

/**
 * Press Delete on the book's page, and answer "Delete this book?" with "Permanently delete this
 * book" (`confirm`) or Cancel. When confirmed, returns once the Bloom API answered and the site left
 * the book's page, and fails when the API refused; when cancelled, once the question has closed.
 * Deleting needs letSiteDeleteBooksThroughBloomApi.
 */
export async function deleteBookFromItsPage(
    page: Page,
    confirm: boolean
): Promise<void> {
    const bookId = bookIdOfPage(page);
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    const dialog = page
        .getByRole("dialog")
        .filter({ hasText: "Delete this book?" });
    await expect(dialog).toBeVisible();
    if (!confirm) {
        await dialog.getByRole("button", { name: "Cancel" }).click();
        await expect(dialog).toHaveCount(0);
        return;
    }
    const deleted = page.waitForResponse(
        (response) =>
            response.request().method() === "DELETE" &&
            new URL(response.url()).pathname.endsWith(`/books/${bookId}`),
        { timeout: 30_000 }
    );
    await dialog
        .getByRole("button", { name: "Permanently delete this book" })
        .click();
    const response = await deleted;
    expect(
        response.ok(),
        `The Bloom API should delete the book ${bookId}, but answered ${response.status()}: ${await response.text()}`
    ).toBe(true);
    await expect(page).not.toHaveURL(new RegExp(`/book/${bookId}`));
}

/** Whether the book's page says that the library has no such book. */
export async function isBookNotFoundShown(page: Page): Promise<boolean> {
    return (
        (await page.getByText("Sorry, we could not find that book.").count()) >
        0
    );
}

/**
 * From now on, keep every bloom:// link that the page hands to Bloom (as the site does by clicking
 * a hidden link) and keep it from reaching the browser, so that Bloom does not start. Returns a
 * function that gives the links handed over so far. Call it before the page opens.
 */
export async function watchLinksHandedToBloom(
    page: Page
): Promise<() => Promise<string[]>> {
    await page.addInitScript(() => {
        const handed: string[] = [];
        ((window as unknown) as {
            __linksHandedToBloom: string[];
        }).__linksHandedToBloom = handed;
        document.addEventListener(
            "click",
            (event) => {
                const link = (event.target as Element | null)?.closest?.("a");
                if (link && link.href.startsWith("bloom:")) {
                    handed.push(link.href);
                    event.preventDefault();
                }
            },
            true
        );
    });
    return () =>
        page.evaluate(
            () =>
                ((window as unknown) as { __linksHandedToBloom?: string[] })
                    .__linksHandedToBloom ?? []
        );
}

/**
 * Press "Download into Bloom for editing" in the owner's box, go past "Almost there…" when the
 * site asks it, and return when "Here it comes!" shows, by which time the site has handed the book
 * to Bloom.
 */
export async function downloadIntoBloomForEditing(page: Page): Promise<void> {
    await page
        .getByRole("button", { name: "Download into Bloom for editing" })
        .click({ timeout: 30_000 });
    const preflight = page
        .getByRole("dialog")
        .filter({ hasText: "Almost there…" });
    const hereItComes = page
        .getByRole("dialog")
        .filter({ hasText: "Here it comes!" });
    await expect(preflight.or(hereItComes)).toBeVisible();
    if (await preflight.isVisible())
        await preflight.getByRole("button", { name: "Download Book" }).click();
    await expect(hereItComes).toBeVisible();
}

/** Press "Try downloading it again" in "Here it comes!". */
export async function tryDownloadingAgain(page: Page): Promise<void> {
    await page
        .getByRole("dialog")
        .filter({ hasText: "Here it comes!" })
        .getByRole("button", { name: "Try downloading it again" })
        .click();
}
