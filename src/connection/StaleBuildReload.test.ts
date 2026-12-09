import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
    dropEventsWhileReloading,
    IReloadDependencies,
    reloadForFailedImport,
    reloadWhenAChunkFailsToLoad,
    resetStaleBuildReloadForTests,
} from "./StaleBuildReload";

// A sessionStorage, and a reload that is only counted.
interface IFakeBrowser {
    reloads: number;
    deps: IReloadDependencies;
}
function fakeBrowser(): IFakeBrowser {
    const stored = new Map<string, string>();
    const browser: IFakeBrowser = {
        reloads: 0,
        deps: {
            getStorage: () => ({
                getItem: (k: string) => stored.get(k) ?? null,
                setItem: (k: string, v: string) => void stored.set(k, v),
            }),
            reload: () => browser.reloads++,
        },
    };
    return browser;
}

function preloadError() {
    return new Event("vite:preloadError", { cancelable: true });
}

// Fake timers also fake Date.now(), which the reload guard reads.
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
    resetStaleBuildReloadForTests();
    vi.useRealTimers();
});

describe("reloadForFailedImport", () => {
    it("reloads the page and keeps Vite from throwing the import's error", () => {
        const browser = fakeBrowser();
        const event = preloadError();
        reloadForFailedImport(event, browser.deps);
        expect(browser.reloads).toBe(1);
        expect(event.defaultPrevented).toBe(true);
        expect(dropEventsWhileReloading({})).toBeNull();
    });

    it("lets the error through, rather than reload again, when a reload did not help", () => {
        const browser = fakeBrowser();
        reloadForFailedImport(preloadError(), browser.deps);
        resetStaleBuildReloadForTests(); // the reloaded page starts afresh
        vi.advanceTimersByTime(30_000);
        const event = preloadError();
        reloadForFailedImport(event, browser.deps);
        expect(browser.reloads).toBe(1);
        expect(event.defaultPrevented).toBe(false);
        const sentryEvent = {};
        expect(dropEventsWhileReloading(sentryEvent)).toBe(sentryEvent);
    });

    it("reloads again for a failure long after the last reload", () => {
        const browser = fakeBrowser();
        reloadForFailedImport(preloadError(), browser.deps);
        vi.advanceTimersByTime(61_000);
        reloadForFailedImport(preloadError(), browser.deps);
        expect(browser.reloads).toBe(2);
    });

    it("never reloads where sessionStorage is blocked, since it could not stop a loop", () => {
        const browser = fakeBrowser();
        browser.deps.getStorage = () => {
            throw new DOMException(
                "The operation is insecure.",
                "SecurityError"
            );
        };
        const event = preloadError();
        reloadForFailedImport(event, browser.deps);
        expect(browser.reloads).toBe(0);
        expect(event.defaultPrevented).toBe(false);
    });
});

describe("dropEventsWhileReloading", () => {
    it("reports errors again when the page is still here after the reload was cancelled", () => {
        reloadForFailedImport(preloadError(), fakeBrowser().deps);
        const sentryEvent = {};
        expect(dropEventsWhileReloading(sentryEvent)).toBeNull();
        vi.advanceTimersByTime(10_000);
        expect(dropEventsWhileReloading(sentryEvent)).toBe(sentryEvent);
    });
});

describe("reloadWhenAChunkFailsToLoad", () => {
    it("reloads when Vite reports a failed import on the window", () => {
        const browser = fakeBrowser();
        reloadWhenAChunkFailsToLoad(browser.deps);
        const event = preloadError();
        window.dispatchEvent(event);
        expect(browser.reloads).toBe(1);
        expect(event.defaultPrevented).toBe(true);
    });
});
