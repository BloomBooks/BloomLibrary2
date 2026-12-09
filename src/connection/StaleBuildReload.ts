// A tab that loaded the site before a deploy still runs the old build. When it next needs one of
// that build's code-split chunks (Footer, UserMenu, BookDetail...), the chunk is gone from the
// server, the import fails, and React shows nothing or "Oops! Something went wrong." Vite raises
// vite:preloadError for every failed dynamic import, and Vite's docs recommend answering it by
// reloading the page, which gets the current build:
// https://vite.dev/guide/build#load-error-handling
// A dynamic import can also fail on a bad connection. A reload is the right answer to that too,
// because each React.lazy component is made once, at module scope, and keeps a failed import
// until the page reloads.
//
// If the reload itself does not help, the next failure must not reload again, or the page would
// reload forever. So we reload at most once per minimumSecondsBetweenReloads, remembered in
// sessionStorage, which survives the reload. Where sessionStorage cannot be used, we never reload.

const storageKey = "bloomlibrary.staleBuildReloadAt";
const minimumSecondsBetweenReloads = 60;
const secondsToWaitForReload = 10;

let reloading = false;

export interface IReloadDependencies {
    // A function, because merely reading window.sessionStorage throws where storage is blocked.
    getStorage: () => Pick<Storage, "getItem" | "setItem">;
    reload: () => void;
}

export function reloadForFailedImport(
    event: Event,
    deps: IReloadDependencies
): void {
    try {
        const storage = deps.getStorage();
        const last = Number(storage.getItem(storageKey) ?? 0);
        const now = Date.now();
        if (now - last < minimumSecondsBetweenReloads * 1000) return;
        storage.setItem(storageKey, String(now));
    } catch {
        return;
    }
    // Stops Vite from throwing the import's error, so the error page doesn't flash up before the
    // reload. The import then resolves to undefined, so React.lazy's read of its default export
    // throws inside a promise, which dropEventsWhileReloading() keeps out of Sentry.
    event.preventDefault();
    reloading = true;
    // A beforeunload handler (the staff panel's, with unsaved edits) can let the user cancel the
    // reload. A page still here after this long was not reloaded, so its errors are reported again.
    setTimeout(() => (reloading = false), secondsToWaitForReload * 1000);
    deps.reload();
}

// Sentry's beforeSend: drops every event while a reload is under way, since errors then come
// from the page we are leaving; returns the event otherwise.
export function dropEventsWhileReloading<T>(event: T): T | null {
    return reloading ? null : event;
}

const browser: IReloadDependencies = {
    getStorage: () => window.sessionStorage,
    reload: () => window.location.reload(),
};

export function reloadWhenAChunkFailsToLoad(deps = browser) {
    window.addEventListener("vite:preloadError", (event) =>
        reloadForFailedImport(event, deps)
    );
}

// For tests.
export function resetStaleBuildReloadForTests() {
    reloading = false;
}
