import { describe, expect, it } from "vitest";
import {
    composeReport,
    countJUnit,
    formatDuration,
    slackBody,
    stepTimings,
    testsPassedOnRetry,
} from "./nightly-report.mjs";

// JUnit as vitest writes it: no skipped count on the root, one <testsuite> per file.
const vitestJUnit = `<?xml version="1.0" encoding="UTF-8" ?>
<testsuites name="vitest tests" tests="5" failures="0" errors="0" time="3.2">
    <testsuite name="src/a.test.ts" tests="3" failures="0" errors="0" skipped="1" time="1.1"></testsuite>
    <testsuite name="src/b.test.ts" tests="2" failures="0" errors="0" skipped="0" time="2.1"></testsuite>
</testsuites>`;

// JUnit as Playwright writes it, with a failure and an error.
const failingPlaywrightJUnit = `<testsuites id="" name="" tests="6" failures="2" skipped="0" errors="0" time="40">
<testsuite name="smoke.spec.ts" timestamp="t" hostname="chromium" tests="4" failures="1" skipped="0" time="20" errors="0"></testsuite>
<testsuite name="audio.spec.ts" timestamp="t" hostname="chromium" tests="2" failures="0" skipped="0" time="20" errors="1"></testsuite>
</testsuites>`;

const passingPlaywrightJUnit = `<testsuites tests="4" failures="0" skipped="0" errors="0">
<testsuite name="search.e2e.ts" tests="4" failures="0" skipped="0" errors="0"></testsuite>
</testsuites>`;

// A Playwright JSON report: one test passed only on a retry, one passed at once.
const jsonWithRetry = JSON.stringify({
    suites: [
        {
            title: "audio.spec.ts",
            file: "audio.spec.ts",
            specs: [
                {
                    title: "plays at once",
                    file: "audio.spec.ts",
                    tests: [{ status: "expected" }],
                },
            ],
            suites: [
                {
                    title: "narration",
                    file: "audio.spec.ts",
                    specs: [
                        {
                            title: "highlights each sentence",
                            file: "audio.spec.ts",
                            tests: [{ status: "flaky" }],
                        },
                    ],
                },
            ],
        },
    ],
});

const allPassed = {
    BUILD: "success",
    BROWSERS: "success",
    UNIT_TESTS: "success",
    E2E_TESTS: "success",
    OLD_CHROMIUM: "success",
    RESULTS_UPLOAD: "success",
};

describe("countJUnit", () => {
    it("sums the counts of every <testsuite>, skipped ones apart", () => {
        expect(countJUnit(vitestJUnit)).toEqual({
            failed: 0,
            passed: 4,
            skipped: 1,
        });
    });
    it("counts an erroring test as a failing one", () => {
        expect(countJUnit(failingPlaywrightJUnit)).toEqual({
            failed: 2,
            passed: 4,
            skipped: 0,
        });
    });
    it("gives null for a missing, empty or unreadable file", () => {
        expect(countJUnit(undefined)).toBeNull();
        expect(countJUnit("")).toBeNull();
        expect(countJUnit("<html>not junit</html>")).toBeNull();
    });
});

describe("testsPassedOnRetry", () => {
    it("names each flaky test by its file and its titles", () => {
        expect(testsPassedOnRetry(JSON.parse(jsonWithRetry))).toEqual([
            '`audio.spec.ts` › "narration › highlights each sentence"',
        ]);
    });
});

describe("formatDuration", () => {
    it("rounds before splitting into minutes", () => {
        expect(formatDuration(119.6)).toBe("2m 0s");
        expect(formatDuration(59.4)).toBe("59s");
    });
});

describe("composeReport", () => {
    const runUrl =
        "https://github.com/BloomBooks/BloomLibrary2/actions/runs/123";

    it("reports a passing night with each suite's counts, times and the run's link", () => {
        const message = composeReport({
            outcomes: allPassed,
            results: {
                "vitest-junit.xml": vitestJUnit,
                "e2e-junit.xml": passingPlaywrightJUnit,
            },
            timings: {
                "Run unit tests": 40,
                "Run the old-Chrome check": 25,
                "Run end-to-end tests": 130,
                total: 400,
            },
            branch: "master",
            runUrl,
        });
        expect(message).toBe(
            [
                "✅ **Bloom Library nightly run passed** on master · 6m 40s",
                "",
                "* ✅ Unit tests (vitest) - 4 passed, 1 skipped (40s)",
                "* ✅ Old-Chrome check - success (25s)",
                "* ✅ End-to-end tests - 4 passed (2m 10s)",
                "",
                `[The run](${runUrl})`,
            ].join("\n")
        );
    });

    it("reports a failing night as failed, with the failing counts", () => {
        const message = composeReport({
            outcomes: { ...allPassed, E2E_TESTS: "failure" },
            results: {
                "vitest-junit.xml": vitestJUnit,
                "e2e-junit.xml": failingPlaywrightJUnit,
            },
            branch: "master",
            runUrl,
        });
        expect(message.split("\n")[0]).toBe(
            "❌ **Bloom Library nightly run failed** on master"
        );
        expect(message).toContain("* ❌ End-to-end tests - 2 failed, 4 passed");
        expect(message).toContain(`[The run](${runUrl})`);
    });

    it("reports a failed old-Chrome check, which has no results file, as failed", () => {
        const message = composeReport({
            outcomes: { ...allPassed, OLD_CHROMIUM: "failure" },
            results: {
                "vitest-junit.xml": vitestJUnit,
                "e2e-junit.xml": passingPlaywrightJUnit,
            },
            timings: { "Run the old-Chrome check": 61 },
            branch: "master",
            runUrl,
        });
        expect(message).toContain("* ❌ Old-Chrome check - failure (1m 1s)");
        expect(message.split("\n")[0]).toBe(
            "❌ **Bloom Library nightly run failed** on master"
        );
    });

    it("names the tests that passed only on a retry, on a night that passed", () => {
        const message = composeReport({
            outcomes: allPassed,
            results: {
                "vitest-junit.xml": vitestJUnit,
                "e2e-junit.xml": passingPlaywrightJUnit,
                "e2e-results.json": jsonWithRetry,
            },
            branch: "master",
            runUrl,
        });
        expect(message.split("\n")[0]).toContain("passed");
        expect(message).toContain(
            'Passed only on a retry:\n* `audio.spec.ts` › "narration › highlights each sentence"'
        );
    });

    it("counts a suite that ran and left no results as a failure", () => {
        const message = composeReport({
            outcomes: allPassed,
            results: { "vitest-junit.xml": vitestJUnit },
            branch: "master",
            runUrl,
        });
        expect(message).toContain("* ❌ End-to-end tests - no results file");
        expect(message.split("\n")[0]).toContain("failed");
    });

    it("says that the build failed and the old-Chrome check did not run, and still counts the other suites", () => {
        const message = composeReport({
            outcomes: {
                ...allPassed,
                BUILD: "failure",
                OLD_CHROMIUM: "skipped",
            },
            results: {
                "vitest-junit.xml": vitestJUnit,
                "e2e-junit.xml": passingPlaywrightJUnit,
            },
            branch: "master",
            runUrl,
        });
        expect(message).toContain("* ❌ Build - failure");
        expect(message).toContain("* ⏭️ Old-Chrome check - skipped");
        expect(message).toContain("* ✅ End-to-end tests - 4 passed");
        expect(message.split("\n")[0]).toContain("failed");
    });

    it("says that the browsers' install failed, and reports the night as failed", () => {
        const message = composeReport({
            outcomes: {
                ...allPassed,
                BROWSERS: "failure",
                E2E_TESTS: "skipped",
            },
            results: { "vitest-junit.xml": vitestJUnit },
            branch: "master",
            runUrl,
        });
        expect(message).toContain(
            "* ❌ Installing Playwright's browsers - failure"
        );
        expect(message).not.toContain("Build");
        expect(message).toContain("* ⏭️ End-to-end tests - skipped");
        expect(message.split("\n")[0]).toBe(
            "❌ **Bloom Library nightly run failed** on master"
        );
    });

    it("reports a night whose results were not uploaded as failed, though its suites passed", () => {
        const message = composeReport({
            outcomes: { ...allPassed, RESULTS_UPLOAD: "failure" },
            results: {
                "vitest-junit.xml": vitestJUnit,
                "e2e-junit.xml": passingPlaywrightJUnit,
            },
            branch: "master",
            runUrl,
        });
        expect(message).toContain("* ❌ Uploading the test results - failure");
        expect(message.split("\n")[0]).toBe(
            "❌ **Bloom Library nightly run failed** on master"
        );
    });

    it("reports a cancelled night as cancelled", () => {
        const message = composeReport({
            outcomes: { ...allPassed, E2E_TESTS: "cancelled" },
            results: { "vitest-junit.xml": vitestJUnit },
            branch: "master",
            runUrl,
        });
        expect(message.split("\n")[0]).toBe(
            "🚫 **Bloom Library nightly run cancelled** on master"
        );
    });

    it("says when a suite's results are counted as passing although its step failed", () => {
        const message = composeReport({
            outcomes: { ...allPassed, UNIT_TESTS: "failure" },
            results: {
                "vitest-junit.xml": vitestJUnit,
                "e2e-junit.xml": passingPlaywrightJUnit,
            },
            branch: "master",
            runUrl,
        });
        expect(message).toContain(
            "* ❌ Unit tests (vitest) - 4 passed, 1 skipped, reported failure with no failing test"
        );
    });
});

describe("stepTimings", () => {
    it("times each finished step, and the job to its last finished step", () => {
        expect(
            stepTimings({
                started_at: "2026-12-21T04:00:00Z",
                steps: [
                    {
                        name: "Build the site",
                        started_at: "2026-12-21T04:01:00Z",
                        completed_at: "2026-12-21T04:02:30Z",
                    },
                    {
                        name: "Run end-to-end tests",
                        started_at: "2026-12-21T04:03:00Z",
                        completed_at: "2026-12-21T04:05:00Z",
                    },
                    {
                        name: "Compose the nightly report",
                        started_at: "2026-12-21T04:05:01Z",
                        completed_at: null,
                    },
                ],
            })
        ).toEqual({
            "Build the site": 90,
            "Run end-to-end tests": 120,
            total: 300,
        });
    });
});

describe("slackBody", () => {
    it("posts to #bloom-team-developers as Markdown, without link previews", () => {
        expect(slackBody("hello")).toEqual({
            channel: "C0CE75BEJTU",
            text: "hello",
            blocks: [{ type: "markdown", text: "hello" }],
            unfurl_links: false,
            unfurl_media: false,
        });
    });
});
