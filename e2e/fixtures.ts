import { test as base, expect } from "@playwright/test";
import type { Request } from "@playwright/test";
import {
    DataSource,
    getDataSourceForHostname,
} from "../src/connection/DataSource";
import { kDevSiteBaseUrl, parseServerHost } from "./devSite";

// Every test imports `test` and `expect` from here, not from @playwright/test, so that the guard
// below runs for every test.
//
// The guard keeps the tests away from production's books. It refuses a run whose base address the
// site would serve with production's data (getDataSourceForHostname, the site's own rule). Then it
// watches every request that the test's browser sends, and fails the test that sent one that
// reads or writes production's books:
// - any request to production's parse server, which it also aborts;
// - a request to the Bloom API's books (api.bloomlibrary.org/v1/books), which serves dev and
//   production alike, without the env=dev that the site adds for dev.
// The Bloom API's reading statistics have no dev copy, so the site reads production's; those are
// left alone.
// The guard listens to requests rather than relying on its route alone, because a route that a
// test or helper adds later takes priority over this one.

const kProductionParseServerHost = parseServerHost(DataSource.Prod);

function readsOrWritesProductionBooks(request: Request): boolean {
    const url = new URL(request.url());
    if (url.hostname === kProductionParseServerHost) return true;
    return (
        url.hostname.endsWith("api.bloomlibrary.org") &&
        url.pathname.includes("/books") &&
        url.searchParams.get("env") !== "dev"
    );
}

export const test = base.extend<{ devOnlyGuard: void }>({
    devOnlyGuard: [
        async ({ context, baseURL }, use, testInfo) => {
            const hostname = new URL(baseURL ?? "").hostname;
            if (getDataSourceForHostname(hostname) !== DataSource.Dev)
                throw new Error(
                    `The end-to-end tests run only against dev.bloomlibrary.org's data. The site ` +
                        `serves ${baseURL} with production's data; use ${kDevSiteBaseUrl}.`
                );

            const productionRequests: string[] = [];
            context.on("request", (request) => {
                if (readsOrWritesProductionBooks(request))
                    productionRequests.push(
                        `${request.method()} ${request.url()}`
                    );
            });
            await context.route(
                (url) => url.hostname === kProductionParseServerHost,
                (route) => route.abort("blockedbyclient")
            );

            await use();

            if (productionRequests.length > 0)
                throw new Error(
                    `The browser sent requests for production's books, which the suite must ` +
                        `never touch. ${testInfo.title}:\n` +
                        productionRequests.join("\n")
                );
        },
        { auto: true },
    ],
});

export { expect };
