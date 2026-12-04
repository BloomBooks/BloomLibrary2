// @vitest-environment node
import { spawnSync } from "child_process";
import {
    existsSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "fs";
import { tmpdir } from "os";
import path from "path";

// Runs deploy-to-s3.sh with a stand-in "aws" that only records each call, one line per call.

const script = path.join(__dirname, "deploy-to-s3.sh");
const bash =
    process.platform === "win32"
        ? "C:\\Program Files\\Git\\bin\\bash.exe"
        : "/bin/bash";

function deploy(...args: string[]): { status: number | null; calls: string[] } {
    const dir = mkdtempSync(path.join(tmpdir(), "deploy-to-s3-"));
    try {
        const log = path.join(dir, "calls.log");
        writeFileSync(
            path.join(dir, "aws"),
            '#!/usr/bin/env bash\nprintf "%s\\n" "$*" >> "$AWS_CALLS"\n',
            { mode: 0o755 }
        );
        const result = spawnSync(bash, [script, ...args], {
            env: {
                ...process.env,
                AWS_CALLS: log,
                PATH: dir + path.delimiter + process.env.PATH,
            },
        });
        const calls = existsSync(log)
            ? readFileSync(log, "utf8").trim().split("\n")
            : [];
        return { status: result.status, calls };
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

describe.skipIf(!existsSync(bash))("deploy-to-s3.sh", () => {
    it("uploads every file before it removes anything", () => {
        const { status, calls } = deploy("alpha.bloomlibrary.org");
        expect(status).toBe(0);
        // Only sync --delete removes anything, and it comes last.
        expect(
            calls.map((call) => call.split(" ").slice(0, 4).join(" "))
        ).toEqual([
            "s3 cp build s3://alpha.bloomlibrary.org",
            "s3 cp build s3://alpha.bloomlibrary.org",
            "s3 sync build s3://alpha.bloomlibrary.org",
        ]);
        expect(calls[2]).toContain("--delete");
        // With no options, it removes from the whole bucket and treats robots.txt like any file.
        expect(calls[2]).not.toContain("--exclude */*");
        expect(calls.join("\n")).not.toContain("robots.txt");
    });

    it("keeps other folders and robots.txt when told to", () => {
        const { status, calls } = deploy(
            "bloomlibrary.org",
            "--keep-other-folders",
            "--keep-robots-txt"
        );
        expect(status).toBe(0);
        expect(calls).toHaveLength(3);
        expect(calls[2]).toContain(
            "--exclude */* --include static/* --include bloom-player/* --include translations/*"
        );
        for (const call of calls) {
            expect(call.endsWith("--exclude robots.txt")).toBe(true);
        }
    });

    it("stops before touching the bucket when given an unknown option", () => {
        const { status, calls } = deploy("bloomlibrary.org", "--keep-robots");
        expect(status).not.toBe(0);
        expect(calls).toEqual([]);
    });
});
