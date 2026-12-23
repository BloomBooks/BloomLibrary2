import type { BrowserContext, Route } from "@playwright/test";
import { kDevSiteBaseUrl } from "../devSite";

// Letting the suite's site get answers from the Bloom API (api.bloomlibrary.org).
//
// The API answers a browser only on the site's own origins: for dev's data, it lets
// https://dev.bloomlibrary.org read its answers, and refuses the CORS preflight of any other
// origin, the suite's http://dev.localhost:5175 among them. So on the suite's site every question
// that the site asks the API with a header of its own (the signed-in user's token) fails, and the
// site behaves as if the user had no rights that only the API knows of.
//
// The functions here make such a request of the browser reach the API from the test's own process,
// where no CORS applies, and hand the API's answer back to the page with the header that lets the
// page read it. The API answers from dev's data, as it would answer dev.bloomlibrary.org: the
// request still carries the site's `env=dev` and the user's token, so the answer is the API's own
// decision for that user and book.

const kApiHost = "api.bloomlibrary.org";

/** The origin that the API lets read its answers about dev's books. */
const kDevSiteOriginThatApiAllows = "https://dev.bloomlibrary.org";

/** Send the browser's requests to the API that `matches` picks, with this HTTP method, from the
 * test's own process, and answer the browser's CORS preflight for them. */
async function relayToBloomApi(
    context: BrowserContext,
    method: "GET" | "DELETE",
    matches: (path: string) => boolean
): Promise<void> {
    const corsHeaders = {
        "Access-Control-Allow-Origin": new URL(kDevSiteBaseUrl).origin,
        "Access-Control-Allow-Headers": "authentication-token",
        "Access-Control-Allow-Methods": method,
    };
    await context.route(
        (url) => url.hostname === kApiHost && matches(url.pathname),
        async (route: Route) => {
            const request = route.request();
            // Only a request about dev's books goes to the API: a request without env=dev is about
            // production's, which fixtures.ts reports, and this keeps it from reaching the API.
            if (new URL(request.url()).searchParams.get("env") !== "dev") {
                await route.abort("blockedbyclient");
                return;
            }
            if (request.method() === "OPTIONS") {
                await route.fulfill({ status: 204, headers: corsHeaders });
                return;
            }
            if (request.method() !== method) {
                await route.fallback();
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

/**
 * From now on, the browser's requests for a book's permissions
 * (`api.bloomlibrary.org/v1/books/<id>:permissions`) reach the API, which answers as it answers
 * dev.bloomlibrary.org, and the page can read the answer.
 */
export async function letSiteAskBloomApiAboutPermissions(
    context: BrowserContext
): Promise<void> {
    await relayToBloomApi(
        context,
        "GET",
        (path) => path.includes("/books/") && path.endsWith(":permissions")
    );
}

/**
 * From now on, the browser's requests to delete a book (`DELETE api.bloomlibrary.org/v1/books/<id>`)
 * reach the API, which deletes the book on dev when the signed-in user may delete it, and the page
 * can read the answer. Use it only in a test whose books are ones that it made.
 */
export async function letSiteDeleteBooksThroughBloomApi(
    context: BrowserContext
): Promise<void> {
    await relayToBloomApi(context, "DELETE", (path) =>
        /\/books\/[^/:]+$/.test(path)
    );
}
