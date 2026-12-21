// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { linkGitHooks } from "./linkGitHooks.mjs";

describe("linkGitHooks", () => {
    let root;
    beforeEach(() => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), "linkGitHooks-"));
        fs.mkdirSync(path.join(root, ".husky"));
        fs.writeFileSync(path.join(root, ".husky", "pre-commit"), "hook");
    });
    afterEach(() => {
        fs.rmSync(root, { recursive: true, force: true });
    });

    it("replaces .git/hooks in a clone with a link to .husky", () => {
        fs.mkdirSync(path.join(root, ".git", "hooks"), { recursive: true });
        fs.writeFileSync(
            path.join(root, ".git", "hooks", "pre-commit.sample"),
            "x"
        );

        expect(linkGitHooks(root)).toBe(true);

        const hooks = path.join(root, ".git", "hooks");
        expect(fs.lstatSync(hooks).isSymbolicLink()).toBe(true);
        expect(fs.readdirSync(hooks)).toEqual(["pre-commit"]);
    });

    it("replaces its own link on a later install and keeps .husky's hooks", () => {
        fs.mkdirSync(path.join(root, ".git", "hooks"), { recursive: true });
        linkGitHooks(root);

        expect(linkGitHooks(root)).toBe(true);

        const hooks = path.join(root, ".git", "hooks");
        expect(fs.lstatSync(hooks).isSymbolicLink()).toBe(true);
        expect(fs.readdirSync(hooks)).toEqual(["pre-commit"]);
        expect(
            fs.readFileSync(path.join(root, ".husky", "pre-commit"), "utf8")
        ).toBe("hook");
    });

    it("leaves a git worktree, whose .git is a file, alone", () => {
        const gitFile = path.join(root, ".git");
        fs.writeFileSync(gitFile, "gitdir: C:/somewhere/.git/worktrees/x\n");

        expect(linkGitHooks(root)).toBe(false);

        expect(fs.readFileSync(gitFile, "utf8")).toBe(
            "gitdir: C:/somewhere/.git/worktrees/x\n"
        );
    });

    it("does nothing where there is no .git", () => {
        expect(linkGitHooks(root)).toBe(false);
        expect(fs.existsSync(path.join(root, ".git"))).toBe(false);
    });
});
