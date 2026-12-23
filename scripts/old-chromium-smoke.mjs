// Runs the built site's app-hosted library (what Bloom Reader shows in "Get more books") and its
// home page in a real copy of the oldest Chromium the site supports (the Chrome entry in
// "browserslist" in package.json), to catch what syntax lowering and polyfills don't, such as a
// browser API or a dependency that needs a newer Chrome. See "Browser support" and "Preflight
// checks" in AGENTS.md. (BL-17113)
//
//   pnpm build && pnpm test:old-chromium
//
// The old Chromium comes from Google's public snapshot archive and is cached in
// node_modules/.cache/old-chromium. The pages load real data from bloomlibrary.org's servers.
//
// Adapted from bloom-player's scripts/old-chromium-smoke.mjs. Keep the parts they share
// (connect, getChromium, branchPoints) in step with it.
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { preview } from "vite";

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Chromium snapshots are numbered by trunk position. The trunk is version N until N branches
// off, so the last snapshot before N's branch point is version N. Add a milestone here when the
// browserslist floor moves; see "Browser support" in AGENTS.md for everything that changes with
// it (https://chromiumdash.appspot.com/branches lists the branch points). This script runs
// Chromium headless, which needs 60 or later.
const branchPoints = { 64: 520840 }; // Win_x64 snapshot 520834 reports 64.0.3282.0

const target = JSON.parse(
    fs.readFileSync(path.join(repoRoot, "package.json"), "utf8")
).browserslist.find((b) => /^chrome /i.test(b));
const milestone = Number(/^chrome >= (\d+)$/i.exec(target)?.[1]);
if (!branchPoints[milestone]) {
    throw new Error(
        `No Chromium branch point for browserslist "${target}"; add it to branchPoints`
    );
}
const platform = { win32: "Win_x64", linux: "Linux_x64" }[process.platform];
if (!platform) {
    throw new Error(`No Chromium snapshots set up for ${process.platform}`);
}
if (!fs.existsSync(path.join(repoRoot, "build", "index.html"))) {
    throw new Error('No build of the site; run "pnpm build" first');
}

const chrome = await getChromium(milestone);
// Serves build/ with the dev proxies (/api, /s3), as when the site runs on localhost, on a port
// Vite picks. open: false because vite.config.ts's server.open would open the developer's
// browser too.
const server = await preview({
    root: repoRoot,
    logLevel: "warn",
    preview: { port: 0, open: false },
});
const site = server.resolvedUrls.local[0].replace(/\/$/, "");
const problems = await checkSite(chrome, site).finally(() => server.close());
for (const problem of problems) console.log(`FAIL ${problem}`);
console.log(
    problems.length
        ? `\n${problems.length} problem(s) in Chrome ${milestone}.`
        : `\nAll pages ran in Chrome ${milestone}.`
);
process.exitCode = problems.length ? 1 : 0;

// Walks through the app-hosted library the way a Bloom Reader user does, then loads the home
// page, in a phone-sized window with an Android WebView's user agent. Returns what went wrong:
// JavaScript errors (thrown, or logged with console.error) and steps whose page never appeared.
async function checkSite(chromeExe, site) {
    const problems = [];
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), "old-chromium-"));
    // Chrome this old can't report a debugging port it picks itself, so pick a free one for it.
    const debugPort = await freePort();
    const browser = spawn(
        chromeExe,
        [
            "--headless",
            "--disable-gpu",
            `--user-data-dir=${profile}`,
            `--remote-debugging-port=${debugPort}`,
            "--no-first-run",
            "--no-sandbox",
            "about:blank",
        ],
        // stderr is kept so that a browser that quits at once (a missing system library, on
        // Linux) can say why.
        { stdio: ["ignore", "ignore", "pipe"] }
    );
    let browserErrors = "";
    browser.stderr.on("data", (chunk) => {
        browserErrors = (browserErrors + chunk).slice(-2000);
    });
    let exitCode = null;
    const exited = new Promise((resolve) => {
        browser.once("exit", (code) => {
            exitCode = code;
            resolve();
        });
        browser.once("error", (e) => {
            problems.push(`could not start ${chromeExe}: ${e.message}`);
            resolve();
        });
    });
    let step = "starting";
    try {
        let pageTarget;
        await waitFor(async () => {
            const targets = await (
                await fetch(`http://127.0.0.1:${debugPort}/json`)
            ).json();
            pageTarget = targets.find((t) => t.type === "page");
            return !!pageTarget;
        });
        const cdp = await connect(
            pageTarget.webSocketDebuggerUrl,
            (method, params) => {
                if (method === "Runtime.exceptionThrown") {
                    const d = params.exceptionDetails;
                    const text = (d.exception?.description || d.text).split(
                        "\n"
                    )[0];
                    const where = d.url
                        ? ` (${new URL(d.url).pathname}:${d.lineNumber + 1})`
                        : "";
                    problems.push(`${step}: error: ${text}${where}`);
                } else if (
                    method === "Runtime.consoleAPICalled" &&
                    params.type === "error"
                ) {
                    const text = params.args
                        .map((a) => a.value ?? a.description ?? "")
                        .join(" ")
                        .split("\n")[0];
                    problems.push(`${step}: console.error: ${text}`);
                }
            }
        );
        await cdp.send("Runtime.enable");
        await cdp.send("Page.enable");
        const fullVersion = (await cdp.eval("navigator.userAgent")).match(
            /Chrome\/([\d.]+)/
        )[1];
        await cdp.send("Network.enable");
        await cdp.send("Network.setUserAgentOverride", {
            userAgent: `Mozilla/5.0 (Linux; Android 9; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/${fullVersion} Mobile Safari/537.36`,
        });
        await cdp.send("Emulation.setDeviceMetricsOverride", {
            width: 412,
            height: 860,
            deviceScaleFactor: 1,
            mobile: true,
            fitWindow: false,
        });

        // Each step: start it (so errors are reported against it), act, then `expect` waits for
        // its `ready` expression (JavaScript) to be truthy.
        const start = (name) => (step = name);
        const expect = async (ready, timeoutMs = 30000) => {
            const ok = await waitFor(() => cdp.eval(ready), timeoutMs).then(
                () => true,
                () => false
            );
            if (ok) console.log(`ok   ${step}`);
            else {
                const text = await cdp.eval(
                    "document.body ? document.body.innerText.slice(0, 80) : ''"
                );
                problems.push(
                    `${step}: never appeared (page shows ${JSON.stringify(
                        text
                    )})`
                );
            }
            return ok;
        };
        // Navigates and waits until the browser is on the new page, so the next step's checks
        // can't see the previous one.
        const go = async (url) => {
            await cdp.send("Page.navigate", { url });
            await waitFor(() =>
                cdp.eval(
                    `location.href === ${JSON.stringify(
                        url
                    )} && document.readyState !== "loading"`
                )
            );
        };
        const linksTo = (pattern) =>
            `[].slice.call(document.querySelectorAll("a")).filter(a => ${pattern}.test(a.href))`;

        // The app-hosted library, as a Bloom Reader user goes through it; it stops at the first
        // step that fails, since the next one needs it.
        const walkLibrary = async () => {
            start("language list");
            await go(`${site}/app-hosted-v1/langs`);
            const languages = linksTo("/\\/language:/");
            // The count in "1103 Languages" is formatted by react-intl, which needs Intl.Locale.
            // The page draws the first 20 cards at once and the rest about a second later
            // (AppHostedLanguageGroup's showAll), so wait until every language has its card:
            // a count taken earlier is about 21, and the search below can match as many.
            const languageCount = `Number((/([\\d,.]+) Languages/.exec(document.body.innerText) || [])[1].replace(/\\D/g, ""))`;
            if (
                !(await expect(
                    `/\\d+ Languages/.test(document.body.innerText) && ${languageCount} > 20 && ${languages}.length >= ${languageCount}`
                ))
            )
                return;
            const before = await cdp.eval(`${languages}.length`);
            // A language a user would tap: the first one past English (whose page, with
            // thousands of books, is slow to fill).
            const languageUrl = await cdp.eval(
                `(${languages}.filter(a => !/language:en$/.test(a.href))[0] || {}).href`
            );

            start("language search");
            await cdp.eval(`document.querySelector("input").focus()`);
            for (const ch of "eng") {
                await cdp.send("Input.dispatchKeyEvent", {
                    type: "char",
                    text: ch,
                });
            }
            // Fewer languages, at least one of them matching. (Not all of them: the search also
            // matches names that a card doesn't show.)
            await expect(
                `document.querySelector("input").value === "eng" && ${languages}.length < ${before} && ${languages}.some(a => /eng/i.test(a.innerText))`
            );

            start("a language's books");
            await go(languageUrl);
            const books = linksTo("/\\/book\\//");
            if (
                !(await expect(
                    `${books}.length > 0 && /\\d+ books/.test(document.body.innerText)`
                ))
            )
                return;

            start("a book's page");
            await go(await cdp.eval(`${books}[0].href`));
            if (!(await expect(`!!document.querySelector("a[download]")`)))
                return;

            start("Read Online");
            await cdp.eval(
                `document.querySelector("button.MuiButton-outlined").click()`
            );
            // Bloom Player, in an iframe on the same origin, shows the book's first page.
            await expect(
                `(function(){var f=document.querySelector("iframe"); var d=f && f.contentDocument; return !!(d && d.querySelector(".swiper-slide-active .bloom-page"));})()`,
                45000
            );
        };
        await walkLibrary();

        start("home page");
        await go(`${site}/`);
        await expect(`/[\\d,]+ books/.test(document.body.innerText)`);
        await sleep(500); // let late errors arrive
        cdp.close();
    } catch (e) {
        problems.push(`${step}: could not drive the browser: ${e.message}`);
        // The browser's own messages say why it never started, or why it died on the way.
        if (step === "starting" || exitCode !== null) {
            const quit =
                exitCode === null ? "" : ` It quit with code ${exitCode}.`;
            problems.push(
                `${step}: the browser's own messages:${quit}\n${
                    browserErrors.trim() || "(none)"
                }`
            );
        }
    } finally {
        browser.kill();
        await exited;
        fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
    }
    return problems;
}

// A minimal Chrome DevTools Protocol client. (Playwright and Puppeteer can't drive a Chrome
// this old.)
async function connect(wsUrl, onEvent) {
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
        ws.addEventListener("open", resolve);
        ws.addEventListener("error", reject);
    });
    let id = 0;
    let closed = false;
    const pending = new Map(); // id -> { resolve, reject }
    ws.addEventListener("message", (event) => {
        const message = JSON.parse(event.data);
        if (message.id && pending.has(message.id)) {
            pending.get(message.id).resolve(message);
            pending.delete(message.id);
        } else if (message.method) onEvent(message.method, message.params);
    });
    // If the browser crashes or drops the connection, fail every request instead of leaving it
    // unanswered, which would hang the test.
    ws.addEventListener("close", () => {
        closed = true;
        for (const { reject } of pending.values()) {
            reject(new Error("the browser's DevTools connection closed"));
        }
        pending.clear();
    });
    const send = (method, params = {}) =>
        new Promise((resolve, reject) => {
            if (closed) {
                reject(new Error("the browser's DevTools connection closed"));
                return;
            }
            pending.set(++id, { resolve, reject });
            ws.send(JSON.stringify({ id, method, params }));
        });
    return {
        send,
        eval: async (expression) =>
            (
                await send("Runtime.evaluate", {
                    expression,
                    returnByValue: true,
                })
            ).result?.result?.value,
        close: () => ws.close(),
    };
}

// The cached Chromium for this milestone, downloading it the first time.
async function getChromium(m) {
    const dir = path.join(
        repoRoot,
        "node_modules",
        ".cache",
        "old-chromium",
        `${platform}-${m}`
    );
    const exe = path.join(
        dir,
        process.platform === "win32" ? "chrome.exe" : "chrome"
    );
    if (fs.existsSync(exe)) return exe;

    const branchPoint = branchPoints[m];
    let snapshot;
    for (const prefix of [
        String(branchPoint).slice(0, -2),
        String(branchPoint - 100).slice(0, -2),
    ]) {
        const listing = await (
            await fetch(
                `https://www.googleapis.com/storage/v1/b/chromium-browser-snapshots/o?prefix=${platform}/${prefix}&delimiter=/&fields=prefixes`
            )
        ).json();
        const positions = (listing.prefixes || [])
            .map((p) => Number(p.split("/")[1]))
            .filter((p) => p <= branchPoint);
        if (positions.length) {
            snapshot = Math.max(...positions);
            break;
        }
    }
    if (!snapshot) {
        throw new Error(
            `No ${platform} Chromium snapshot found just before position ${branchPoint}`
        );
    }

    // Older Windows snapshots are named chrome-win32.zip, newer ones chrome-win.zip.
    const names =
        process.platform === "win32"
            ? ["chrome-win32.zip", "chrome-win.zip"]
            : ["chrome-linux.zip"];
    // Unpack next to the cache folder, so the final rename stays on one filesystem.
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    const tmp = fs.mkdtempSync(path.join(path.dirname(dir), "download-"));
    try {
        let zip;
        for (const name of names) {
            const response = await fetch(
                `https://storage.googleapis.com/chromium-browser-snapshots/${platform}/${snapshot}/${name}`
            );
            if (response.ok) {
                console.log(
                    `Downloading Chromium ${m} (${platform} snapshot ${snapshot}, about 120 MB)...`
                );
                zip = path.join(tmp, name);
                await pipeline(
                    Readable.fromWeb(response.body),
                    fs.createWriteStream(zip)
                );
                break;
            }
        }
        if (!zip) {
            throw new Error(
                `No Chromium download for ${platform} snapshot ${snapshot}`
            );
        }
        console.log(`Unpacking to ${dir}`);
        if (process.platform === "win32") {
            // Windows' own tar unpacks zips (Git Bash's GNU tar, if first on PATH, can't).
            const windowsTar = path.join(
                process.env.SystemRoot || "C:\\Windows",
                "System32",
                "tar.exe"
            );
            execFileSync(windowsTar, ["-xf", zip, "-C", tmp]);
        } else execFileSync("unzip", ["-q", zip, "-d", tmp]);
        const unpacked = fs
            .readdirSync(tmp)
            .find((f) => f.startsWith("chrome-") && !f.endsWith(".zip"));
        fs.renameSync(path.join(tmp, unpacked), dir);
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
    }
    return exe;
}

async function waitFor(check, timeoutMs = 20000) {
    const end = Date.now() + timeoutMs;
    for (;;) {
        try {
            if (await check()) return;
        } catch {
            // not ready yet
        }
        if (Date.now() > end) throw new Error("timed out");
        await sleep(100);
    }
}

function freePort() {
    return new Promise((resolve) => {
        const s = net.createServer().listen(0, () => {
            const { port } = s.address();
            s.close(() => resolve(port));
        });
    });
}
