// @vitest-environment node
import { spawnSync } from "child_process";
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "fs";
import { tmpdir } from "os";
import path from "path";

// Runs deploy-to-s3.sh with a stand-in "aws" that records each call, one line per call, and can be
// told to fail a given call or to print something from the sync.

const script = path.join(__dirname, "deploy-to-s3.sh");
const bash =
    process.env.GIT_BASH ??
    (process.platform === "win32"
        ? "C:\\Program Files\\Git\\bin\\bash.exe"
        : "/bin/bash");

const standInAws = `#!/usr/bin/env bash
printf "%s\\n" "$*" >> "$AWS_CALLS"
call=$(( $(wc -l < "$AWS_CALLS") ))
if [ "$call" = "\${AWS_FAIL_ON_CALL:-}" ]; then exit 1; fi
if [ "$2" = "sync" ] && [ -n "\${AWS_SYNC_OUTPUT:-}" ]; then echo "$AWS_SYNC_OUTPUT"; fi
`;

interface IRun {
    status: number | null;
    stderr: string;
    calls: string[];
}

function deploy(
    args: string[],
    options: { failOnCall?: number; syncOutput?: string; build?: boolean } = {}
): IRun {
    const dir = mkdtempSync(path.join(tmpdir(), "deploy-to-s3-"));
    try {
        // The script deploys ./build, so it runs in a folder with a small built site.
        if (options.build !== false) {
            mkdirSync(path.join(dir, "build", "static"), { recursive: true });
            writeFileSync(path.join(dir, "build", "index.html"), "<html>");
            writeFileSync(path.join(dir, "build", "static", "index-1.js"), "");
        }
        const bin = path.join(dir, "bin");
        mkdirSync(bin);
        writeFileSync(path.join(bin, "aws"), standInAws, { mode: 0o755 });
        const log = path.join(dir, "calls.log");
        const env: NodeJS.ProcessEnv = {
            ...process.env,
            AWS_CALLS: log,
            AWS_FAIL_ON_CALL: String(options.failOnCall ?? ""),
            AWS_SYNC_OUTPUT: options.syncOutput ?? "",
            PATH: bin + path.delimiter + process.env.PATH,
            // Should a real aws CLI ever run in place of the stand-in, give it nothing to deploy
            // with: no credentials and an address where nothing answers.
            AWS_ACCESS_KEY_ID: "not-a-key",
            AWS_SECRET_ACCESS_KEY: "not-a-secret",
            AWS_ENDPOINT_URL: "http://127.0.0.1:9",
            AWS_CONFIG_FILE: path.join(dir, "no-config"),
            AWS_SHARED_CREDENTIALS_FILE: path.join(dir, "no-credentials"),
        };
        delete env.AWS_PROFILE;
        delete env.AWS_SESSION_TOKEN;
        const result = spawnSync(bash, [script, ...args], {
            cwd: dir,
            env,
            encoding: "utf8",
        });
        const calls = existsSync(log)
            ? readFileSync(log, "utf8").trim().split("\n")
            : [];
        return { status: result.status, stderr: result.stderr, calls };
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

// A sync with --delete and without --dryrun is the only call that removes anything.
const removes = (call: string) =>
    call.startsWith("s3 rm") ||
    (call.includes("--delete") && !call.includes("--dryrun"));

const cleanup =
    "s3 sync build s3://bloomlibrary.org --delete --size-only --no-progress" +
    " --exclude */* --include static/* --include bloom-player/* --include translations/*" +
    " --exclude robots.txt";

describe("deploy-to-s3.sh", () => {
    it("has a bash to run it with", () => {
        // Set GIT_BASH to bash's path if it is somewhere else.
        expect(existsSync(bash)).toBe(true);
    });

    it("uploads every file, index.html last, before it removes anything", () => {
        const { status, calls } = deploy(["alpha.bloomlibrary.org"]);
        expect(status).toBe(0);
        // Only the sync without --dryrun removes anything, and it comes last.
        expect(calls.map(removes)).toEqual([false, false, false, false, true]);
        expect(
            calls.map((call) => call.split(" ").slice(0, 4).join(" "))
        ).toEqual([
            "s3 cp build s3://alpha.bloomlibrary.org",
            "s3 cp build s3://alpha.bloomlibrary.org",
            "s3 cp build/index.html s3://alpha.bloomlibrary.org/index.html",
            "s3 sync build s3://alpha.bloomlibrary.org",
            "s3 sync build s3://alpha.bloomlibrary.org",
        ]);
        // With no options, it removes from the whole bucket and treats robots.txt like any file.
        expect(calls[4]).not.toContain("--exclude */*");
        expect(calls.join("\n")).not.toContain("robots.txt");
    });

    it("gives the production deploy exactly these commands", () => {
        const { status, calls } = deploy([
            "bloomlibrary.org",
            "--keep-other-folders",
            "--keep-robots-txt",
        ]);
        expect(status).toBe(0);
        expect(calls).toEqual([
            "s3 cp build s3://bloomlibrary.org --recursive --cache-control max-age=31536000" +
                " --exclude * --include static/* --include bloom-player/* --exclude *.htm",
            "s3 cp build s3://bloomlibrary.org --recursive --cache-control no-cache" +
                " --exclude static/* --exclude bloom-player/* --include *.htm --exclude index.html" +
                " --exclude robots.txt",
            "s3 cp build/index.html s3://bloomlibrary.org/index.html --cache-control no-cache",
            cleanup + " --dryrun",
            cleanup,
        ]);
    });

    it.each([1, 2, 3, 4])(
        "removes nothing when call %i fails",
        (failOnCall) => {
            const { status, calls } = deploy(["alpha.bloomlibrary.org"], {
                failOnCall,
            });
            expect(status).not.toBe(0);
            expect(calls).toHaveLength(failOnCall);
            expect(calls.some(removes)).toBe(false);
        }
    );

    it("removes nothing when the cleanup would upload anything", () => {
        const { status, stderr, calls } = deploy(["alpha.bloomlibrary.org"], {
            syncOutput:
                "(dryrun) upload: build/static/index-1.js to s3://alpha.bloomlibrary.org/static/index-1.js",
        });
        expect(status).not.toBe(0);
        expect(stderr).toContain("Removed nothing");
        expect(calls.some(removes)).toBe(false);
    });

    it("cleans up when the dry run only removes old files", () => {
        const { status, calls } = deploy(["alpha.bloomlibrary.org"], {
            syncOutput:
                "(dryrun) delete: s3://alpha.bloomlibrary.org/static/index-0.js",
        });
        expect(status).toBe(0);
        expect(calls.some(removes)).toBe(true);
    });

    it.each([
        ["without a bucket", [], true],
        ["with an unknown option", ["bloomlibrary.org", "--keep-robots"], true],
        ["without a built site", ["bloomlibrary.org"], false],
    ])(
        "stops before touching the bucket %s",
        (_, args: string[], build: boolean) => {
            const { status, calls } = deploy(args, { build });
            expect(status).not.toBe(0);
            expect(calls).toEqual([]);
        }
    );
});
