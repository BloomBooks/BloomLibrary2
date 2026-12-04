import { defineConfig, devices } from "@playwright/test";
import { kDevSiteBaseUrl, kDevSitePort } from "./e2e/devSite";

// The end-to-end suite. It runs this checkout's site in Vite's dev server and points a browser at
// it as dev.localhost, so that the site reads and writes dev.bloomlibrary.org's data, never
// production's. See e2e/README.md.
export default defineConfig({
    testDir: "./e2e",
    // *.e2e.ts, not *.spec.ts or *.test.ts, so that Vitest does not try to run these files.
    testMatch: "**/*.e2e.ts",
    // The tests share dev.bloomlibrary.org and one test account, so they run one at a time.
    fullyParallel: false,
    workers: 1,
    forbidOnly: !!process.env.CI,
    retries: 0,
    timeout: 90_000,
    expect: { timeout: 20_000 },
    reporter: process.env.CI
        ? [["list"], ["html", { open: "never" }]]
        : [["list"]],
    use: {
        baseURL: kDevSiteBaseUrl,
        trace: "retain-on-failure",
        screenshot: "only-on-failure",
        video: "retain-on-failure",
    },
    projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
    webServer: {
        // --open false: vite.config.ts opens a browser tab for a developer, which a test run must not.
        command: `pnpm copyInBloomPlayer && vite --port ${kDevSitePort} --strictPort --open false`,
        url: `http://localhost:${kDevSitePort}`,
        reuseExistingServer: !process.env.CI,
        timeout: 180_000,
    },
});
