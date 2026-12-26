// The Sentry release for a build of the given commit. A build with no commit (a local build) gets
// "", which sends no release. vite.config.ts runs this at build time; keep it free of imports.
export function sentryRelease(commitSha: string | undefined): string {
    return commitSha ? `bloomlibrary@${commitSha}` : "";
}
