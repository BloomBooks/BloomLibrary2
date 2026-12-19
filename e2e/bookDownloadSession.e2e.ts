import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { answerBookDownloads, kStubDownloadToken } from "./helpers/bloomApi";

// Before a book file downloads from api.bloomlibrary.org/v1/fs, the site gets a download token: it
// runs Cloudflare Turnstile and POSTs the Turnstile token to /v1/download-session, then adds the
// download token it gets back to the file's URL (BL-17460; src/connection/DownloadSession.ts).
// These tests click the book page's PDF button and check that the session request comes first and
// the file is asked for with the token, that a second download reuses the session, and that a
// rejected Turnstile token stops the download until the user retries.
//
// Turnstile is the real one: off bloomlibrary.org the site uses Cloudflare's always-passes test
// site key, whose token is XXXX.DUMMY.TOKEN.XXXX. The test answers the download-session endpoint
// and the file itself, so these tests don't depend on the API worker.

const kDummyTurnstileToken = "XXXX.DUMMY.TOKEN.XXXX";

async function openBookWithPdf(page: Page, bookId: string) {
    await page.goto(`/book/${bookId}`);
    const pdfButton = page.getByRole("button", { name: "Download PDF" });
    await expect(pdfButton).toBeVisible({ timeout: 30_000 });
    return pdfButton;
}

test("a book download gets a download session first, and the next download reuses it", async ({
    page,
    context,
    devBooks,
}) => {
    const events = await answerBookDownloads(context, [200]);
    const book = await devBooks.findHarvestedBookWithPdf();
    const pdfButton = await openBookWithPdf(page, book.id);

    await pdfButton.click();
    await expect
        .poll(() => events.map((e) => e.kind), { timeout: 30_000 })
        .toEqual(["session", "file"]);
    expect(events[0]).toEqual({
        kind: "session",
        turnstileToken: kDummyTurnstileToken,
    });
    const fileUrl = new URL((events[1] as { url: string }).url);
    // The file's own parameters stay, and the token comes after them.
    expect(fileUrl.searchParams.get("download")).toBe("1");
    expect(fileUrl.searchParams.get("v")).toBeTruthy();
    expect(fileUrl.search.endsWith(`&${kStubDownloadToken}`)).toBe(true);

    await pdfButton.click();
    await expect
        .poll(() => events.map((e) => e.kind), { timeout: 30_000 })
        .toEqual(["session", "file", "file"]);
});

test("a rejected download session asks to retry: declining downloads nothing, retrying downloads", async ({
    page,
    context,
    devBooks,
}) => {
    const events = await answerBookDownloads(context, [403, 403, 200]);
    const book = await devBooks.findHarvestedBookWithPdf();
    const pdfButton = await openBookWithPdf(page, book.id);

    // Decline the first time it asks, accept the second.
    const dialogs: string[] = [];
    page.on("dialog", (dialog) => {
        dialogs.push(dialog.message());
        if (dialogs.length === 1) dialog.dismiss();
        else dialog.accept();
    });

    await pdfButton.click();
    await expect.poll(() => dialogs.length, { timeout: 30_000 }).toBe(1);
    expect(dialogs[0]).toContain("could not confirm");

    // The next click is rejected too; this time the user retries, and the retry gets a session.
    // A file from the declined click would show up in this list as well.
    await pdfButton.click();
    await expect
        .poll(() => events.map((e) => e.kind), { timeout: 30_000 })
        .toEqual(["session", "session", "session", "file"]);
    expect(dialogs).toHaveLength(2);
});
