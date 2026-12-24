import { expect } from "@playwright/test";
import type { Frame, Page } from "@playwright/test";
import { kDevSiteBaseUrl } from "../devSite";

// The library as another site embeds it: in a frame of that site's page
// (src/components/Embedding/EmbeddingHost.tsx). In a frame, a collection's page shows only when
// Contentful's settings let it be embedded: the settings for the domain that the frame's address
// names (`?bl-domain=<domain>`), or else the older settings for that one collection
// ("embed-<urlKey>"). Otherwise the frame shows a sentence that says why it refuses. The
// statistics and report pages of a collection (src/components/Routes.tsx) refuse any frame by
// throwing an error, which the site's error page shows.

/** The id of the frame in the page that stands for the embedding site. */
const kFrameId = "embedding-site-frame";

// The sentences with which EmbeddingHost refuses a collection.
const kRefusal = /^(Embedded is not supported for .*|.* is not enabled\.|Mismatch between the embed settings.*)$/;

// What ErrorBoundary.tsx shows in place of a page that threw.
const kErrorMessage = "Oops! Something went wrong.";

/**
 * Open `path` of the library (a collection's urlKey, or an address within one such as
 * "<urlKey>/stats") in a frame of another page, as a site that embeds Bloom Library does, with
 * `?bl-domain=<domain>` in the frame's address when `domain` is given. Returns the frame once it
 * shows a row of books, a refusal or the error page.
 */
export async function openEmbeddedLibrary(
    page: Page,
    path: string,
    domain?: string
): Promise<Frame> {
    const address =
        `${kDevSiteBaseUrl}/${path}` +
        (domain ? `?bl-domain=${encodeURIComponent(domain)}` : "");
    await page.setContent(
        `<iframe id="${kFrameId}" src="${address}" style="width: 1200px; height: 900px"></iframe>`
    );
    const frame = await (await page
        .locator(`#${kFrameId}`)
        .elementHandle())!.contentFrame();
    if (!frame) throw new Error("The embedding page has no frame.");
    await expect(
        frame
            .locator("li[role='region'] a[href*='/book/']")
            .or(frame.locator("h1").filter({ hasText: kRefusal }))
            .or(frame.getByText(kErrorMessage, { exact: true }))
            .first(),
        `The frame showed neither books nor a refusal at ${address}`
    ).toBeVisible({ timeout: 30_000 });
    return frame;
}

/** The sentence with which the frame refuses to show a collection, or undefined when it shows it. */
export async function getEmbeddingRefusal(
    frame: Frame
): Promise<string | undefined> {
    const refusal = frame.locator("h1").filter({ hasText: kRefusal });
    if ((await refusal.count()) === 0) return undefined;
    return ((await refusal.first().textContent()) ?? "").trim();
}

/** Whether the frame or the page shows the site's error page ("Oops! Something went wrong."). */
export async function isErrorPageShown(where: Page | Frame): Promise<boolean> {
    return (await where.getByText(kErrorMessage, { exact: true }).count()) > 0;
}
