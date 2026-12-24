import { expect } from "@playwright/test";
import type { Dialog, FrameLocator, Locator, Page } from "@playwright/test";
import { kDevSiteBaseUrl } from "../devSite";
import { waitForPlayerToStart } from "./readView";
import { fillSignInForm } from "./account";
import type { TestAccount } from "./account";

// A book's page as anybody sees it: READ, the button that hands the book to Bloom (Translate, or
// "Get this Template" for a template), the phone's READ OFFLINE and Get Bloom Reader, and the PDF,
// ePUB and BloomPUB downloads (src/components/BookDetail/BookDetailHeaderGroup.tsx and
// DownloadsGroup.tsx).
//
// The page decides which buttons to show from the book's record and from the device that it runs
// on (src/components/OSFeaturesContext.tsx reads the browser's user agent and platform once, as
// the page loads), so a test that plays a phone calls playDevice before the page opens.
//
// When the uploader limited a book to one country, a press asks a service where the visitor is
// (Book.checkCountryPermissions in src/model/Book.ts), and outside that country the page refuses
// with an alert that names the country. placeVisitorInCountry decides where the visitor is.

/** The downloads that the page offers as icons under "Download". */
export type DownloadFormat = "pdf" | "epub" | "bloomReader";

/** How the page shows a download: an icon that downloads, a grey icon that does nothing, or no
 * icon at all. */
export type DownloadShown = "offered" | "disabled" | "hidden";

/** The devices that a test can play, as the browser describes them to the page. */
const kDevices = {
    androidPhone: {
        userAgent:
            "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
        platform: "Linux armv8l",
    },
    iPhone: {
        userAgent:
            "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
        platform: "iPhone",
    },
};
export type Device = keyof typeof kDevices;

/**
 * From now on, have the browser describe itself to the page as `device`: its user agent,
 * appVersion and platform, whatever machine the test runs on (the platform of Chrome on a Linux
 * runner says Linux, which the site takes for a computer that runs Bloom). Call it before the page
 * opens.
 */
export async function playDevice(page: Page, device: Device): Promise<void> {
    await page.addInitScript((description) => {
        const define = (name: string, value: string) =>
            Object.defineProperty(Navigator.prototype, name, {
                get: () => value,
                configurable: true,
            });
        define("userAgent", description.userAgent);
        define("appVersion", description.userAgent.replace(/^Mozilla\//, ""));
        define("platform", description.platform);
    }, kDevices[device]);
}

/** The buttons that a book's page shows. */
export interface BookPageButtons {
    read: boolean;
    /** "READ OFFLINE: Download into Bloom Reader", which a phone that runs Bloom Reader gets. */
    readOffline: boolean;
    /** The big "Get Bloom Reader" button beside READ OFFLINE. */
    getBloomReader: boolean;
    /** "Translate into your language!", which hands the book to Bloom. */
    translate: boolean;
    /** "Get this Template", which a template book offers in place of Translate. */
    getTemplate: boolean;
    downloads: Record<DownloadFormat, DownloadShown>;
}

/** The service that tells the site which country the visitor is in (an AWS gateway to
 * ipinfo.io). */
const kWhereIsVisitorUrl =
    "https://58nig3vzci.execute-api.us-east-2.amazonaws.com/Production";

/** The service that the site asks for the name of a country, by its code. */
const kCountryNameHost = "restcountries.eu";

function readButton(where: Page | FrameLocator): Locator {
    // The button's name is its icon's words and then its own: "READ READ".
    return where.getByRole("button", { name: /^READ(?! OFFLINE)/ });
}

function translateButton(where: Page | FrameLocator): Locator {
    return where.getByRole("button", { name: /Translate into .*language/ });
}

function downloadIcon(where: Page | FrameLocator, format: DownloadFormat) {
    return where.getByTestId(`download-${format}`);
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

/**
 * Open a book's page, and return once it shows the book's title and its downloads, whichever of
 * them the device gets. `bookId` is the record's objectId.
 */
export async function openBookPageForButtons(
    page: Page,
    bookId: string
): Promise<void> {
    await page.goto(`/book/${bookId}`);
    await waitForBookButtons(page);
    await letPageRedraw(page);
}

/**
 * Open a book's page inside a frame of another page, as a site that embeds Bloom Library does, and
 * return the frame once it shows the book's title and its downloads.
 */
export async function openBookPageEmbedded(
    page: Page,
    bookId: string
): Promise<FrameLocator> {
    const address = `${kDevSiteBaseUrl}/book/${bookId}`;
    await page.setContent(
        `<iframe id="embedded-library" src="${address}" style="width: 1200px; height: 900px"></iframe>`
    );
    const frame = page.frameLocator("#embedded-library");
    await waitForBookButtons(frame);
    await letPageRedraw(page);
    return frame;
}

async function waitForBookButtons(where: Page | FrameLocator): Promise<void> {
    await expect(where.locator("h1").first()).toBeVisible({ timeout: 30_000 });
    // The caption over the download icons comes with the book's record, as the buttons do.
    await expect(
        where.getByText("Download", { exact: true }).first()
    ).toBeVisible({ timeout: 30_000 });
}

/** Which buttons the page shows, and how it shows each download. */
export async function getBookPageButtons(
    where: Page | FrameLocator
): Promise<BookPageButtons> {
    const downloadShown = async (
        format: DownloadFormat
    ): Promise<DownloadShown> => {
        const icon = downloadIcon(where, format);
        if ((await icon.count()) === 0) return "hidden";
        // An icon that offers nothing keeps the default pointer.
        return (await icon.evaluate((e) => getComputedStyle(e).cursor)) ===
            "pointer"
            ? "offered"
            : "disabled";
    };
    const shown = async (locator: Locator) => (await locator.count()) > 0;
    return {
        read: await shown(readButton(where)),
        readOffline: await shown(
            where.getByRole("button", { name: /READ OFFLINE/ })
        ),
        // A link drawn as a button beside READ; the downloads have a small link of the same name.
        getBloomReader: await shown(
            where
                .locator("#twoButtons")
                .getByRole("link", { name: "Get Bloom Reader" })
        ),
        translate: await shown(translateButton(where)),
        getTemplate: await shown(
            where.getByRole("button", { name: /Get this Template/ })
        ),
        downloads: {
            pdf: await downloadShown("pdf"),
            epub: await downloadShown("epub"),
            bloomReader: await downloadShown("bloomReader"),
        },
    };
}

/** What the tooltip of a download icon says when the pointer rests on it: why the download is
 * not available, or, for one that is, what it downloads. */
export async function getDownloadTooltip(
    page: Page,
    format: DownloadFormat
): Promise<string> {
    const icon = downloadIcon(page, format);
    await icon.hover();
    const tooltip = page.getByRole("tooltip");
    await expect(tooltip).toBeVisible();
    const text = (await tooltip.innerText()).trim();
    await page.mouse.move(0, 0);
    await expect(tooltip).toHaveCount(0);
    return text;
}

/**
 * Decide which country the site finds the visitor in, from now on. `countryNames` answers the
 * site's question for a country's name by its code; without it, the question goes to the real
 * service. Call it before pressing a button of a book whose uploader limited it to a country.
 */
export async function placeVisitorInCountry(
    page: Page,
    countryCode: string,
    countryNames?: Record<string, string>
): Promise<void> {
    // A page's routes come before the fake library's, which are the browser context's.
    await page.route(kWhereIsVisitorUrl, (route) =>
        route.fulfill({
            status: 200,
            contentType: "application/json",
            headers: { "Access-Control-Allow-Origin": "*" },
            body: JSON.stringify({ country: countryCode }),
        })
    );
    await page.route(
        (url) => url.hostname === kCountryNameHost,
        async (route) => {
            if (!countryNames) return route.continue();
            const code = /\/alpha\/([^/?]+)/.exec(route.request().url())?.[1];
            const name = code && countryNames[code];
            if (!name)
                return route.fulfill({
                    status: 404,
                    headers: { "Access-Control-Allow-Origin": "*" },
                });
            await route.fulfill({
                status: 200,
                contentType: "application/json",
                headers: { "Access-Control-Allow-Origin": "*" },
                body: JSON.stringify({ name }),
            });
        }
    );
}

/** What came of pressing one of the page's buttons: the words of the alert with which the page
 * refused, or nothing when it went ahead. */
export type PressResult = { refused: string } | { refused?: undefined };

/**
 * Press `button`, and return the alert with which the page refused, or nothing once `wentAhead`
 * resolves. Fails, saying so, when the page did neither.
 */
async function pressAndSeeWhetherRefused(
    page: Page,
    button: Locator,
    what: string,
    wentAhead: () => Promise<unknown>
): Promise<PressResult> {
    // An alert with which the page refuses is answered by this press alone: the listener goes
    // when the press is decided, so that a later press's alert is not answered twice.
    let onDialog: ((dialog: Dialog) => void) | undefined;
    const refusal = new Promise<PressResult>((resolve) => {
        onDialog = (dialog) => {
            const message = dialog.message();
            dialog.dismiss().catch(() => undefined);
            resolve({ refused: message });
        };
        page.on("dialog", onDialog);
    });
    const ahead = wentAhead().then(
        () => ({} as PressResult),
        () => {
            throw new Error(
                `Pressing ${what} neither refused with an alert nor went ahead.`
            );
        }
    );
    // Whichever answers first decides; a refusal stops the wait for going ahead from mattering.
    ahead.catch(() => undefined);
    try {
        await button.click();
        return await Promise.race([refusal, ahead]);
    } finally {
        page.off("dialog", onDialog!);
    }
}

/** Press READ, and return when the page refused, or when the book's READ view (`/player/<id>`)
 * shows a page and the player has finished starting the book. */
export async function pressRead(page: Page): Promise<PressResult> {
    return pressAndSeeWhetherRefused(
        page,
        readButton(page),
        "READ",
        async () => {
            await page.waitForURL(/\/player\//, { timeout: 30_000 });
            const bookId = /\/player\/([^/?#]+)/.exec(page.url())![1];
            await waitForPlayerToStart(page, bookId);
        }
    );
}

/**
 * Keep every file download that the page starts from now on, and answer it with a file of
 * `bytes` zero bytes (an empty file unless given), so that a test on the fake library can see
 * which file the page asked for. A page that asks only for the file's size (a HEAD request, as
 * the app-hosted Download button does) gets the same answer, readable from the page's origin.
 * Returns a function that gives the addresses asked for so far, HEAD requests left out.
 */
export async function watchFileDownloads(
    page: Page,
    bytes = 0
): Promise<() => string[]> {
    const asked: string[] = [];
    await page.route(
        (url) =>
            url.pathname.includes("/fs/") && url.searchParams.has("download"),
        async (route) => {
            if (route.request().method() !== "HEAD")
                asked.push(route.request().url());
            await route.fulfill({
                status: 200,
                contentType: "application/octet-stream",
                headers: {
                    "Content-Disposition": 'attachment; filename="file"',
                    "Access-Control-Allow-Origin": "*",
                },
                body: Buffer.alloc(bytes),
            });
        }
    );
    return () => [...asked];
}

/** Press a download icon, and return when the page refused, or started downloading the file. */
export async function pressDownload(
    page: Page,
    format: DownloadFormat
): Promise<PressResult> {
    return pressAndSeeWhetherRefused(
        page,
        downloadIcon(page, format),
        `the ${format} download`,
        () => page.waitForEvent("download", { timeout: 30_000 })
    );
}

/** Press a download icon, and return the file that the browser downloaded: the name that it
 * saved it under, and its bytes. */
export async function downloadFile(
    page: Page,
    format: DownloadFormat
): Promise<{ name: string; path: string }> {
    const download = page.waitForEvent("download", { timeout: 60_000 });
    await downloadIcon(page, format).click();
    const file = await download;
    expect(
        await file.failure(),
        `The ${format} download should finish`
    ).toBeNull();
    return { name: file.suggestedFilename(), path: await file.path() };
}

/**
 * Go past "Almost there…", which asks whether Bloom is installed, when the site asks it, and
 * return when "Here it comes!" shows, by which time the site has handed the book to Bloom.
 * Returns the words of "Almost there…", or undefined when the site did not ask.
 */
export async function goPastDownloadToBloomDialogs(
    page: Page
): Promise<string | undefined> {
    const preflight = page
        .getByRole("dialog")
        .filter({ hasText: "Almost there…" });
    const hereItComes = page
        .getByRole("dialog")
        .filter({ hasText: "Here it comes!" });
    await expect(preflight.or(hereItComes)).toBeVisible();
    let asked: string | undefined;
    if (await preflight.isVisible()) {
        asked = (await preflight.innerText()).trim();
        await preflight.getByRole("button", { name: "Download Book" }).click();
    }
    await expect(hereItComes).toBeVisible();
    return asked;
}

/**
 * Press "Translate into your language!", or "Get this Template" for a template, and return when
 * the page refused, or showed "Almost there…" or "Here it comes!". To hand the book to Bloom, go
 * on with goPastDownloadToBloomDialogs.
 */
export async function pressTranslate(page: Page): Promise<PressResult> {
    const button = translateButton(page).or(
        page.getByRole("button", { name: /Get this Template/ })
    );
    return pressAndSeeWhetherRefused(page, button, "Translate", () =>
        expect(
            page
                .getByRole("dialog")
                .filter({ hasText: /Almost there…|Here it comes!/ })
        ).toBeVisible({ timeout: 30_000 })
    );
}

// Report (src/components/BookDetail/ReportButton.tsx and ReportDialog.tsx): a signed-in person
// writes their concern about the book, and Send hands it to the parse server's sendConcernEmail
// function, which emails it to the team. Anybody else is asked to sign in.

/** A report that the page sent: what it would have emailed to the team. */
export interface ConcernReport {
    fromAddress: string;
    content: string;
    bookId: string;
}

/**
 * Catch every report that the page sends from now on, so that none reaches the server and no
 * email goes out, and answer each as the server does when it sent the email. Returns a function
 * that gives the reports caught so far. Call it before the page opens.
 */
export async function catchConcernReports(
    page: Page
): Promise<() => ConcernReport[]> {
    const reports: ConcernReport[] = [];
    await page.context().route("**/functions/sendConcernEmail", (route) => {
        const corsHeaders = {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Headers": "*",
            "Access-Control-Allow-Methods": "POST, OPTIONS",
        };
        if (route.request().method() === "OPTIONS")
            return route.fulfill({ status: 204, headers: corsHeaders });
        reports.push(route.request().postDataJSON() as ConcernReport);
        return route.fulfill({
            status: 200,
            headers: corsHeaders,
            contentType: "application/json",
            body: JSON.stringify({ result: "" }),
        });
    });
    return () => [...reports];
}

/** What the Report dialog shows: whether it asks the person to sign in, or, to a signed-in person,
 * the book's title, the address that replies go to and whether Send can be pressed. */
export interface ReportDialogShown {
    asksToSignIn: boolean;
    title?: string;
    repliesTo?: string;
    sendEnabled?: boolean;
}

function reportDialog(page: Page): Locator {
    return page.getByRole("dialog");
}

/** Press the book's Report button, and return what the dialog that opens shows. */
export async function pressReport(page: Page): Promise<ReportDialogShown> {
    await page.getByRole("button", { name: "Report" }).click();
    await expect(reportDialog(page)).toBeVisible();
    return getReportDialog(page);
}

/** What the open Report dialog shows. */
export async function getReportDialog(page: Page): Promise<ReportDialogShown> {
    const dialog = reportDialog(page);
    const signIn = dialog.locator("#please-sign-in");
    const form = dialog.locator("#report-problem");
    await expect(signIn.or(form)).toBeVisible();
    if (await signIn.isVisible()) return { asksToSignIn: true };
    const replies = await form
        .getByText("Replies will be sent to the email address")
        .innerText();
    return {
        asksToSignIn: false,
        title: (await form.locator("h1").innerText()).trim(),
        repliesTo: replies.split(":").pop()!.trim(),
        sendEnabled: await dialog
            .getByRole("button", { name: "Send" })
            .isEnabled(),
    };
}

/** Press the Report dialog's button that asks the person to sign in, and sign in as `account` in
 * the sign-in dialog that it opens. Returns once the header shows the account signed in. */
export async function signInFromReportDialog(
    page: Page,
    account: TestAccount
): Promise<void> {
    await reportDialog(page)
        .locator("#please-sign-in")
        .getByRole("button")
        .click();
    await fillSignInForm(page, account);
}

/** Type `concern` in the open Report dialog, as a signed-in person does. */
export async function typeConcern(page: Page, concern: string): Promise<void> {
    await reportDialog(page).locator("textarea").fill(concern);
}

/** Press the Report dialog's Send, and return the words of the alert with which the page then
 * says how it went. */
export async function sendReport(page: Page): Promise<string> {
    const alert = page.waitForEvent("dialog", { timeout: 30_000 });
    await reportDialog(page).getByRole("button", { name: "Send" }).click();
    const shown = await alert;
    const message = shown.message();
    await shown.accept();
    await expect(reportDialog(page)).toBeHidden();
    return message;
}

/** Close the Report dialog with its Close (or Cancel) button, sending nothing. */
export async function closeReportDialog(page: Page): Promise<void> {
    await reportDialog(page)
        .getByRole("button", { name: /^(Close|Cancel)$/ })
        .click();
    await expect(reportDialog(page)).toBeHidden();
}
