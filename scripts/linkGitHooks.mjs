// Run by "prepare", after "husky install". Husky points git at .husky through core.hooksPath,
// but GitKraken runs the hooks in .git/hooks and ignores core.hooksPath, so in a clone .git/hooks
// becomes a link to .husky.
//
// In a git worktree (such as an Orca workspace), .git is a file that names the worktree's folder
// inside the main clone's .git, and git takes the hooks from the main clone, so there is nothing to
// link. A link attempted there fails, and the failure makes pnpm treat the install as unfinished.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function linkGitHooks(root) {
    const gitPath = path.join(root, ".git");
    if (!fs.statSync(gitPath, { throwIfNoEntry: false })?.isDirectory()) {
        return false;
    }
    const hooksPath = path.join(gitPath, "hooks");
    fs.rmSync(hooksPath, { recursive: true, force: true });
    // On Windows a link to a folder is made as a junction, which needs no special rights; a
    // junction needs an absolute target. Elsewhere the type is ignored and the link is relative.
    const target =
        process.platform === "win32"
            ? path.join(root, ".husky")
            : path.join("..", ".husky");
    fs.symlinkSync(target, hooksPath, "junction");
    return true;
}

// Real paths on both sides, since a clone opened through a junction, link or subst drive gives
// argv[1] a path that differs from the module's real path.
if (
    process.argv[1] &&
    fs.realpathSync(process.argv[1]) ===
        fs.realpathSync(fileURLToPath(import.meta.url))
) {
    linkGitHooks(process.cwd());
}
