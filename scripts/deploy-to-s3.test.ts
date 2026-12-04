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
        expect(calls).toHaveLength(3);
        const removing = calls.map(
            (call) => call.startsWith("s3 rm") || call.includes("--delete")
        );
        expect(removing).toEqual([false, false, true]);
        expect(calls[0]).toMatch(
            /^s3 cp build s3:\/\/alpha\.bloomlibrary\.org /
        );
        expect(calls[1]).toMatch(
            /^s3 cp build s3:\/\/alpha\.bloomlibrary\.org /
        );
        expect(calls[2]).toMatch(
            /^s3 sync build s3:\/\/alpha\.bloomlibrary\.org /
        );
    });

    it("removes from the whole bucket unless told to keep other folders", () => {
        const whole = deploy("alpha.bloomlibrary.org").calls[2];
        expect(whole).not.toContain("--exclude */*");

        const limited = deploy("bloomlibrary.org", "--keep-other-folders")
            .calls[2];
        expect(limited).toContain(
            "--exclude */* --include static/* --include bloom-player/* --include translations/*"
        );
    });

    it("neither uploads nor removes robots.txt when told to keep it", () => {
        const { calls } = deploy(
            "bloomlibrary.org",
            "--keep-other-folders",
            "--keep-robots-txt"
        );
        expect(calls).toHaveLength(3);
        for (const call of calls) {
            expect(call.endsWith("--exclude robots.txt")).toBe(true);
        }
        for (const call of deploy("dev.bloomlibrary.org").calls) {
            expect(call).not.toContain("robots.txt");
        }
    });

    it("stops before touching the bucket when given an unknown option", () => {
        const { status, calls } = deploy("bloomlibrary.org", "--keep-robots");
        expect(status).not.toBe(0);
        expect(calls).toEqual([]);
    });
});
