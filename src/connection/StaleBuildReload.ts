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

let reloading = false;

export interface IReloadDependencies {
    // A function, because merely reading window.sessionStorage throws where storage is blocked.
    getStorage: () => Pick<Storage, "getItem" | "setItem">;
    reload: () => void;
    now: () => number;
}

// Returns true if it started a reload.
export function reloadForFailedImport(
    event: Event,
    deps: IReloadDependencies
): boolean {
    try {
        const storage = deps.getStorage();
        const last = Number(storage.getItem(storageKey) ?? 0);
        const now = deps.now();
        if (now - last < minimumSecondsBetweenReloads * 1000) return false;
        storage.setItem(storageKey, String(now));
    } catch {
        return false;
    }
    // Stops Vite from throwing the import's error. The import then resolves to undefined, which
    // makes React.lazy throw instead, so dropEventsWhileReloading() keeps that out of Sentry.
    event.preventDefault();
    reloading = true;
    deps.reload();
    return true;
}

// Sentry's beforeSend: drops every event once a reload has started, since errors after that come
// from the page we are leaving; returns the event otherwise.
export function dropEventsWhileReloading<T>(event: T): T | null {
    return reloading ? null : event;
}

export function reloadWhenAChunkFailsToLoad() {
    window.addEventListener("vite:preloadError", (event) => {
        reloadForFailedImport(event, {
            getStorage: () => window.sessionStorage,
            reload: () => window.location.reload(),
            now: () => Date.now(),
        });
    });
}

// For tests.
export function resetStaleBuildReloadForTests() {
    reloading = false;
}
