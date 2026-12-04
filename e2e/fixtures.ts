import { test as base, expect } from "@playwright/test";
import { kDevSiteBaseUrl, kProductionParseServerHost } from "./devSite";

// Every test imports `test` and `expect` from here, not from @playwright/test, so that the guard
// below runs for every test.
//
// The guard refuses to let a test touch production's data. It checks that the run's baseURL is a
// "dev" hostname (the site chooses its database from that), and it aborts every request that the
// page sends to production's parse server, failing the test that sent it. A run that a developer
// points somewhere else by mistake therefore stops before it reads or writes a real user's book.
export const test = base.extend<{ devOnlyGuard: void }>({
    devOnlyGuard: [
        async ({ page, baseURL }, use, testInfo) => {
            const hostname = new URL(baseURL ?? "").hostname;
            if (!hostname.startsWith("dev"))
                throw new Error(
                    `The end-to-end tests run only against dev.bloomlibrary.org's data, which the ` +
                        `site uses when its hostname starts with "dev". This run's baseURL is ` +
                        `${baseURL}; use ${kDevSiteBaseUrl}.`
                );

            const productionRequests: string[] = [];
            await page.route(
                (url) => url.hostname === kProductionParseServerHost,
                async (route) => {
                    productionRequests.push(
                        `${route.request().method()} ${route.request().url()}`
                    );
                    await route.abort("blockedbyclient");
                }
            );

            await use();

            if (productionRequests.length > 0)
                throw new Error(
                    `The page sent requests to production's parse server, which the suite must ` +
                        `never touch; they were aborted. ${testInfo.title}:\n` +
                        productionRequests.join("\n")
                );
        },
        { auto: true },
    ],
});

export { expect };
