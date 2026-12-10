import type { BrowserContext } from "@playwright/test";
import { kDevSiteBaseUrl } from "../devSite";

// Letting the suite's site get answers from the Bloom API (api.bloomlibrary.org).
//
// The API answers a browser only on the site's own origins: for dev's data, it lets
// https://dev.bloomlibrary.org read its answers, and refuses the CORS preflight of any other
// origin, the suite's http://dev.localhost:5175 among them. So on the suite's site every question
// that the site asks the API with a header of its own (the signed-in user's token) fails, and the
// site behaves as if the user had no rights that only the API knows of.
//
// letSiteAskBloomApiAboutPermissions makes the browser's question about a book's permissions reach
// the API from the test's own process, where no CORS applies, and hands the API's answer back to
// the page with the header that lets the page read it. The API answers from dev's data, as it would
// answer dev.bloomlibrary.org: the request still carries the site's `env=dev` and the user's token,
// so the answer is the API's own decision for that user and book.

const kApiHost = "api.bloomlibrary.org";

/** The origin that the API lets read its answers about dev's books. */
const kDevSiteOriginThatApiAllows = "https://dev.bloomlibrary.org";

/**
 * From now on, the browser's requests for a book's permissions
 * (`api.bloomlibrary.org/v1/books/<id>:permissions`) reach the API, which answers as it answers
 * dev.bloomlibrary.org, and the page can read the answer.
 */
export async function letSiteAskBloomApiAboutPermissions(
    context: BrowserContext
): Promise<void> {
    const corsHeaders = {
        "Access-Control-Allow-Origin": new URL(kDevSiteBaseUrl).origin,
        "Access-Control-Allow-Headers": "authentication-token",
        "Access-Control-Allow-Methods": "GET",
    };
    await context.route(
        (url) =>
            url.hostname === kApiHost &&
            url.pathname.includes("/books/") &&
            url.pathname.endsWith(":permissions"),
        async (route) => {
            const request = route.request();
            if (request.method() === "OPTIONS") {
                await route.fulfill({ status: 204, headers: corsHeaders });
                return;
            }
            const response = await route.fetch({
                headers: {
                    ...request.headers(),
                    origin: kDevSiteOriginThatApiAllows,
                    referer: `${kDevSiteOriginThatApiAllows}/`,
                },
            });
            await route.fulfill({
                response,
                headers: { ...response.headers(), ...corsHeaders },
            });
        }
    );
}
