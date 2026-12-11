import type { Event as SentryEvent } from "@sentry/browser";

// A tab that loaded the site before a deploy still runs the old build. When it next needs one of
// that build's code-split chunks (Footer, UserMenu, BookDetail...), the chunk is gone from the
// server, the import fails, and React shows nothing or "Oops! Something went wrong." Vite raises
// vite:preloadError for every failed dynamic import, and Vite's docs recommend answering it by
// reloading the page, which gets the current build:
// https://vite.dev/guide/build#load-error-handling
// A dynamic import can also fail on a bad connection. A reload is the right answer to that too,
// because each codeSplit() component is made once, at module scope, and keeps a failed import
// until the page reloads.
//
// The import still fails as usual, as in Vite's example, so if the user cancels the reload (a
// beforeunload prompt, such as the staff panel's with unsaved edits), the page shows its error page.
//
// While the browser reports no connection, a reload would only replace the page with the
// browser's own "No internet" page. So we wait, and reload once the connection is back.
//
// If the reload itself does not help, the next failure must not reload again, or the page would
// reload forever. So we reload at most once per minimumSecondsBetweenReloads, remembered in
// sessionStorage, which survives the reload. Where sessionStorage cannot be used, we never reload.

const storageKey = "bloomlibrary.staleBuildReloadAt";
const minimumSecondsBetweenReloads = 60;
const secondsToWaitForReload = 10;

// While a reload is under way, the messages of the import errors that the page we are leaving
// raises. A stale build usually fails several chunks at once (Footer, UserMenu, BookDetail...).
const failedWhileReloading = new Set<string>();

export interface IReloadDependencies {
    // A function, because merely reading window.sessionStorage throws where storage is blocked.
    getStorage: () => Pick<Storage, "getItem" | "setItem">;
    reload: () => void;
    isOffline: () => boolean;
    onceOnline: (callback: () => void) => void;
}

export function reloadForFailedImport(
    event: VitePreloadErrorEvent,
    deps: IReloadDependencies
): void {
    if (failedWhileReloading.size) {
        failedWhileReloading.add(event.payload.message);
        return;
    }
    if (deps.isOffline()) {
        // When the connection is back, the first of these reloads, and the rest find the reload
        // under way.
        deps.onceOnline(() => reloadForFailedImport(event, deps));
        return;
    }
    try {
        const storage = deps.getStorage();
        const last = Number(storage.getItem(storageKey) ?? 0);
        const now = Date.now();
        if (now - last < minimumSecondsBetweenReloads * 1000) return;
        storage.setItem(storageKey, String(now));
    } catch {
        return;
    }
    failedWhileReloading.add(event.payload.message);
    // A page still here after this long was not reloaded (the user cancelled it), so its import
    // errors are reported again.
    setTimeout(
        () => failedWhileReloading.clear(),
        secondsToWaitForReload * 1000
    );
    deps.reload();
}

// Sentry's beforeSend: while a reload is under way, drops the errors of the imports that failed,
// which the page we are leaving reports; returns every other event.
export function dropChunkErrorWhileReloading<T extends SentryEvent>(
    event: T
): T | null {
    if (!failedWhileReloading.size) return event;
    const failed = [...failedWhileReloading];
    const isFailedImport = (value?: string) =>
        failed.some((m) => value?.includes(m));
    return event.exception?.values?.some((v) => isFailedImport(v.value))
        ? null
        : event;
}

const browser: IReloadDependencies = {
    getStorage: () => window.sessionStorage,
    reload: () => window.location.reload(),
    isOffline: () => !navigator.onLine,
    onceOnline: (callback) =>
        window.addEventListener("online", callback, { once: true }),
};

export function reloadWhenAChunkFailsToLoad(deps = browser) {
    window.addEventListener("vite:preloadError", (event) =>
        reloadForFailedImport(event, deps)
    );
}

// For tests.
export function resetStaleBuildReloadForTests() {
    failedWhileReloading.clear();
}
