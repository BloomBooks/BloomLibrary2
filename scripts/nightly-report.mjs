// Composes the Slack report of a nightly run (.github/workflows/nightly.yml), in the same form as
// BloomDesktop's nightly report: a headline that says how the night went, one line per suite with
// its counts and time, the tests that passed only on a retry, and a link to the run. The Greenhouse
// finds the report in #bloom-team-developers by that link, and posts its triage of the run in the
// report's thread.
//
// Adapted from bloom-player's scripts/nightly-report.mjs, so that the three repositories' nightly
// reports read alike. Keep the form of the report in step with it.
//
//   node scripts/nightly-report.mjs <results folder>
//   node scripts/nightly-report.mjs --post      (posts $CONTENT to Slack)
//
// It reads each suite's JUnit file, and Playwright's JSON report for the tests that passed only on
// a retry, from the results folder. The steps' outcomes, the run's link and the branch come from the
// environment (see main). With GH_TOKEN, API_URL, REPO, RUN_ID and JOB_NAME set, it reads the
// steps' timings from GitHub's jobs API. It prints the message, and appends it to $GITHUB_OUTPUT as
// `content` when that is set.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** The suites, in the order the workflow runs them. `step` is the name of the workflow step that
 * runs the suite (its timing is read by that name), `outcomeVariable` the environment variable that
 * holds that step's outcome, `junit` its results file and `json` its Playwright JSON report. */
const suites = [
    {
        label: "Unit tests (vitest)",
        step: "Run unit tests",
        outcomeVariable: "UNIT_TESTS",
        junit: "vitest-junit.xml",
    },
    {
        // scripts/old-chromium-smoke.mjs writes no results file: its step's outcome is its result.
        label: "Old-Chrome check",
        step: "Run the old-Chrome check",
        outcomeVariable: "OLD_CHROMIUM",
    },
    {
        label: "End-to-end tests",
        step: "Run end-to-end tests",
        outcomeVariable: "E2E_TESTS",
        junit: "e2e-junit.xml",
        json: "e2e-results.json",
    },
];

const glyphs = {
    success: "✅",
    failure: "❌",
    skipped: "⏭️",
    cancelled: "🚫",
};

/** The counts in a JUnit file's text, summed over its <testsuite> elements (vitest's root element
 * has no skipped count, while Playwright's has; the suites have it in both), or null when the text
 * holds no <testsuite>, which is how a suite that reported nothing must read. */
export function countJUnit(xml) {
    if (!xml) return null;
    const suiteTags = xml.match(/<testsuite\b[^>]*>/g);
    if (!suiteTags) return null;
    const attribute = (tag, name) =>
        Number(new RegExp(`\\b${name}="(\\d+)"`).exec(tag)?.[1] ?? 0);
    let tests = 0;
    let failed = 0;
    let skipped = 0;
    for (const tag of suiteTags) {
        tests += attribute(tag, "tests");
        // An erroring test is a failing test as far as the reader cares.
        failed += attribute(tag, "failures") + attribute(tag, "errors");
        skipped += attribute(tag, "skipped");
    }
    return { failed, passed: tests - failed - skipped, skipped };
}

/** The tests in a Playwright JSON report that passed only on a retry, as "file › title". */
export function testsPassedOnRetry(report) {
    const found = [];
    const visit = (suite, titles) => {
        for (const spec of suite.specs ?? []) {
            for (const test of spec.tests ?? []) {
                if (test.status === "flaky") {
                    found.push(
                        `\`${spec.file}\` › "${[...titles, spec.title].join(
                            " › "
                        )}"`
                    );
                }
            }
        }
        for (const child of suite.suites ?? []) {
            // A file's own suite is titled with the file name, which the line already gives.
            visit(
                child,
                child.title === child.file ? titles : [...titles, child.title]
            );
        }
    };
    for (const suite of report?.suites ?? []) visit(suite, []);
    return found;
}

/** "2m 5s", or "45s". Rounds to whole seconds before splitting, so 119.6 s reads "2m 0s". */
export function formatDuration(seconds) {
    const whole = Math.round(seconds);
    return whole >= 60
        ? `${Math.floor(whole / 60)}m ${whole % 60}s`
        : `${whole}s`;
}

function formatOutcome(label, outcome) {
    // An empty outcome means the step's condition was never evaluated: the job stopped before it.
    const said = outcome || "did not run";
    return `${glyphs[said] ?? "❓"} ${label} - ${said}`;
}

/** One suite's line. A suite that ran shows its counts, which say more than "failure"; one that
 * left no readable results reads as failed, so the night cannot look good while it is red. A suite
 * that writes no results file (`junit` unset) shows its step's outcome. */
function formatSuite({ label, junit }, outcome, counts, seconds) {
    // No timing for a suite that never ran: GitHub reports a skipped step as starting and ending at
    // once, which would read "(0s)".
    if (!outcome || outcome === "skipped" || outcome === "cancelled") {
        return formatOutcome(label, outcome);
    }
    const time = seconds == null ? "" : ` (${formatDuration(seconds)})`;
    if (!junit) return `${formatOutcome(label, outcome)}${time}`;
    if (!counts) return `${glyphs.failure} ${label} - no results file${time}`;
    const parts = [];
    if (counts.failed > 0) parts.push(`${counts.failed} failed`);
    parts.push(`${counts.passed} passed`);
    if (counts.skipped > 0) parts.push(`${counts.skipped} skipped`);
    if (outcome === "failure" && counts.failed === 0) {
        parts.push("reported failure with no failing test");
    }
    const glyph = counts.failed > 0 ? glyphs.failure : glyphs[outcome] ?? "❓";
    return `${glyph} ${label} - ${parts.join(", ")}${time}`;
}

/** The whole message. `outcomes` maps each suite's outcomeVariable, BUILD (the site's build, which
 * the old-Chrome check needs) and BROWSERS (the step that installs Playwright's browsers, which the
 * end-to-end tests need) and RESULTS_UPLOAD (the upload of the results, which the triage reads) to
 * its step's outcome; `results` maps each suite's file names to their
 * text (absent when missing); `timings` maps step names to seconds, with `total` the whole job's
 * time. */
export function composeReport({
    outcomes,
    results,
    timings = {},
    branch,
    runUrl,
}) {
    const lines = [];
    // The build and the browsers' install are prerequisites, not suites, so each gets a line only
    // when it is why a suite below has nothing to say. Neither waits for the other: the unit tests
    // and the end-to-end tests do not need the build.
    if (outcomes.BUILD !== "success")
        lines.push(formatOutcome("Build", outcomes.BUILD));
    if (outcomes.BROWSERS !== "success")
        lines.push(
            formatOutcome("Installing Playwright's browsers", outcomes.BROWSERS)
        );
    // Without its results the night cannot be triaged, however its suites went.
    if (outcomes.RESULTS_UPLOAD !== "success")
        lines.push(
            formatOutcome("Uploading the test results", outcomes.RESULTS_UPLOAD)
        );
    const retried = [];
    for (const suite of suites) {
        const outcome = outcomes[suite.outcomeVariable];
        lines.push(
            formatSuite(
                suite,
                outcome,
                countJUnit(results[suite.junit]),
                timings[suite.step]
            )
        );
        if (suite.json && results[suite.json]) {
            try {
                retried.push(
                    ...testsPassedOnRetry(JSON.parse(results[suite.json]))
                );
            } catch {
                lines.push(
                    `${glyphs.failure} ${suite.label} - its JSON report could not be read`
                );
            }
        }
    }

    const cancelled = Object.values(outcomes).includes("cancelled");
    const anyFailed = lines.some((line) => line.startsWith(glyphs.failure));
    const headline = cancelled
        ? "🚫 **Bloom Library nightly run cancelled**"
        : anyFailed || outcomes.BUILD !== "success"
        ? "❌ **Bloom Library nightly run failed**"
        : "✅ **Bloom Library nightly run passed**";
    const elapsed =
        timings.total == null ? "" : ` · ${formatDuration(timings.total)}`;

    const message = [
        `${headline} on ${branch}${elapsed}`,
        "",
        ...lines.map((l) => `* ${l}`),
    ];
    if (retried.length > 0) {
        message.push(
            "",
            "Passed only on a retry:",
            ...retried.map((t) => `* ${t}`)
        );
    }
    message.push("", `[The run](${runUrl})`);
    return message.join("\n");
}

/** Each step's time in seconds, by name, and the job's time to its last finished step as `total`,
 * from GitHub's jobs API. Returns {} when it cannot read them: a report without timings still says
 * what broke. */
async function readTimings() {
    const { GH_TOKEN, API_URL, REPO, RUN_ID, JOB_NAME } = process.env;
    if (!GH_TOKEN || !API_URL || !REPO || !RUN_ID || !JOB_NAME) return {};
    try {
        const response = await fetch(
            `${API_URL}/repos/${REPO}/actions/runs/${RUN_ID}/jobs?filter=latest&per_page=100`,
            {
                headers: {
                    Authorization: `Bearer ${GH_TOKEN}`,
                    Accept: "application/vnd.github+json",
                },
            }
        );
        if (!response.ok)
            throw new Error(`the jobs API answered ${response.status}`);
        const job = (await response.json()).jobs.find(
            (j) => j.name === JOB_NAME
        );
        if (!job) throw new Error(`no job named ${JOB_NAME}`);
        return stepTimings(job);
    } catch (error) {
        console.error(
            `Could not read step timings, continuing without them: ${error}`
        );
        return {};
    }
}

/** Each finished step's time in seconds, by name, and `total`, from the job's start to the end of
 * its last finished step (this report runs in the job, which has not finished yet). */
export function stepTimings(job) {
    const timings = {};
    let lastEnded = null;
    for (const step of job.steps ?? []) {
        if (!step.started_at || !step.completed_at) continue;
        const ended = Date.parse(step.completed_at);
        timings[step.name] = (ended - Date.parse(step.started_at)) / 1000;
        if (lastEnded == null || ended > lastEnded) lastEnded = ended;
    }
    if (job.started_at && lastEnded != null) {
        timings.total = (lastEnded - Date.parse(job.started_at)) / 1000;
    }
    return timings;
}

function readResults(folder) {
    const results = {};
    for (const suite of suites) {
        for (const name of [suite.junit, suite.json]) {
            if (!name) continue;
            const file = path.join(folder, name);
            if (fs.existsSync(file))
                results[name] = fs.readFileSync(file, "utf8");
        }
    }
    return results;
}

/** The chat.postMessage body for #bloom-team-developers (private, so named by its id). Slack's
 * `markdown` block renders the report's Markdown as written, `text` is what a notification shows,
 * and link previews are off: a preview of the run would be taller than the report. */
export function slackBody(content) {
    return {
        channel: "C0CE75BEJTU", // bloom-team-developers
        text: content,
        blocks: [{ type: "markdown", text: content }],
        unfurl_links: false,
        unfurl_media: false,
    };
}

/** Posts CONTENT as the Bloom bot, with the organization secret BLOOM_SLACK_BOT_TOKEN (the "Bloom
 * bot" Slack app's Bot User OAuth Token, a member of the channel). */
async function post() {
    const token = process.env.BLOOM_SLACK_BOT_TOKEN;
    if (!token) {
        throw new Error(
            "BLOOM_SLACK_BOT_TOKEN is not set as a secret that this repository can use, so the nightly could not be reported to Slack."
        );
    }
    const response = await fetch("https://slack.com/api/chat.postMessage", {
        method: "POST",
        headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json; charset=utf-8",
        },
        body: JSON.stringify(slackBody(process.env.CONTENT ?? "")),
    });
    const reply = await response.json();
    // Slack answers HTTP 200 even when it refuses a message; `ok` says which.
    if (!reply.ok)
        throw new Error(`Slack refused the nightly report: ${reply.error}`);
}

async function main() {
    if (process.argv[2] === "--post") return post();
    const folder = process.argv[2];
    if (!folder)
        throw new Error(
            "usage: node scripts/nightly-report.mjs <results folder>"
        );
    const outcomes = Object.fromEntries(
        [
            "BUILD",
            "BROWSERS",
            "RESULTS_UPLOAD",
            ...suites.map((s) => s.outcomeVariable),
        ].map((v) => [v, process.env[v] ?? ""])
    );
    const content = composeReport({
        outcomes,
        results: readResults(folder),
        timings: await readTimings(),
        branch: process.env.BRANCH ?? "master",
        runUrl: process.env.RUN_URL ?? "",
    });
    console.log(content);
    if (process.env.GITHUB_OUTPUT) {
        fs.appendFileSync(
            process.env.GITHUB_OUTPUT,
            `content<<REPORT_MESSAGE_EOF\n${content}\nREPORT_MESSAGE_EOF\n`
        );
    }
}

if (
    process.argv[1] &&
    path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
    await main();
}
