import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

// Signing in from Bloom (src/components/User/LoginForEditor.tsx). Bloom opens
// `/login-for-editor?port=<its port>` in the person's browser; the page asks them to sign in, then
// tells the Bloom that listens on that port who signed in (a POST to
// `http://localhost:<port>/bloom/api/external/login`, src/editor.ts), and says how that went.
// Bloom opens `/login-for-editor?mode=logout&port=<its port>` to sign the person out; the page
// then asks that Bloom to come to the front (`.../external/bringToFront`).
//
// No Bloom runs in the suite: watchCallsToBloom answers for it.

/** A port on which no Bloom listens, so that a call that the test did not answer fails, rather
 * than reaching a Bloom that a developer is running (Bloom listens from 8089). */
export const kFakeBloomPort = 18089;

/** A call that the page made to Bloom: which of Bloom's external endpoints, and what it sent. */
export interface CallToBloom {
    endpoint: string;
    body: Record<string, unknown> | undefined;
}

/**
 * Answer, in Bloom's place, every call that the page makes to a Bloom listening on `port` from now
 * on: as Bloom does when it took the call, or with an error when `answer` is "fail". Returns a
 * function that gives the calls so far. Call it before the page opens.
 */
export async function watchCallsToBloom(
    page: Page,
    port: number,
    answer: "accept" | "fail" = "accept"
): Promise<() => CallToBloom[]> {
    const calls: CallToBloom[] = [];
    // The page is on another origin than Bloom, so the browser asks Bloom first whether it may
    // post JSON there (a CORS preflight), as Bloom's server allows.
    const corsHeaders = {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "*",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
    };
    await page
        .context()
        .route(`http://localhost:${port}/bloom/api/external/**`, (route) => {
            const request = route.request();
            if (request.method() === "OPTIONS")
                return route.fulfill({ status: 204, headers: corsHeaders });
            calls.push({
                endpoint: new URL(request.url()).pathname.replace(
                    "/bloom/api/external/",
                    ""
                ),
                body: request.postData()
                    ? (request.postDataJSON() as Record<string, unknown>)
                    : undefined,
            });
            return route.fulfill({
                status: answer === "accept" ? 200 : 500,
                headers: corsHeaders,
                body: "",
            });
        });
    return () => [...calls];
}

/**
 * Open the page that Bloom opens to have the person sign in (or, with `mode` "logout", to sign
 * them out), naming the port on which that Bloom listens.
 */
export async function openLoginForEditor(
    page: Page,
    port: number,
    mode?: "logout"
): Promise<void> {
    await page.goto(
        `/login-for-editor?port=${port}${mode ? `&mode=${mode}` : ""}`
    );
}

/**
 * The message that the page shows once it is done: that the person signed in (or out), or that
 * telling Bloom failed. Waits for it.
 */
export async function getLoginForEditorMessage(page: Page): Promise<string> {
    const dialog = page
        .getByRole("dialog")
        .filter({ has: page.getByRole("button", { name: "Close" }) });
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    return (await dialog.locator(".MuiDialogContent-root").innerText()).trim();
}

/** Press Close on the page's message, and return the path of the page that the site then shows. */
export async function closeLoginForEditorMessage(page: Page): Promise<string> {
    await page
        .getByRole("dialog")
        .getByRole("button", { name: "Close" })
        .click();
    await expect(page).not.toHaveURL(/login-for-editor/);
    return new URL(page.url()).pathname;
}
