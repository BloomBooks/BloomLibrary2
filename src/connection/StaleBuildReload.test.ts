import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { Event as SentryEvent } from "@sentry/browser";
import {
    dropChunkErrorWhileReloading,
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

const chunkError =
    "Failed to fetch dynamically imported module: https://bloomlibrary.org/static/BookDetail-x1.js";

function preloadError(): VitePreloadErrorEvent {
    const event = new Event("vite:preloadError", {
        cancelable: true,
    }) as VitePreloadErrorEvent;
    event.payload = new TypeError(chunkError);
    return event;
}

function sentryEvent(message: string): SentryEvent {
    return { exception: { values: [{ type: "TypeError", value: message }] } };
}

// Fake timers also fake Date.now(), which the reload guard reads.
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
    resetStaleBuildReloadForTests();
    vi.useRealTimers();
});

describe("reloadForFailedImport", () => {
    it("reloads the page and lets the import fail as usual", () => {
        const browser = fakeBrowser();
        const event = preloadError();
        reloadForFailedImport(event, browser.deps);
        expect(browser.reloads).toBe(1);
        expect(event.defaultPrevented).toBe(false);
    });

    it("does not reload again when a reload did not help", () => {
        const browser = fakeBrowser();
        reloadForFailedImport(preloadError(), browser.deps);
        resetStaleBuildReloadForTests(); // the reloaded page starts afresh
        vi.advanceTimersByTime(30_000);
        reloadForFailedImport(preloadError(), browser.deps);
        expect(browser.reloads).toBe(1);
        const error = sentryEvent(chunkError);
        expect(dropChunkErrorWhileReloading(error)).toBe(error);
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
        reloadForFailedImport(preloadError(), browser.deps);
        expect(browser.reloads).toBe(0);
    });
});

describe("dropChunkErrorWhileReloading", () => {
    it("drops only the failed import's error while the reload is under way", () => {
        reloadForFailedImport(preloadError(), fakeBrowser().deps);
        expect(
            dropChunkErrorWhileReloading(sentryEvent(chunkError))
        ).toBeNull();
        const other = sentryEvent("Cannot read properties of undefined");
        expect(dropChunkErrorWhileReloading(other)).toBe(other);
    });

    it("also drops the errors of other imports that fail while the reload is under way", () => {
        const browser = fakeBrowser();
        reloadForFailedImport(preloadError(), browser.deps);
        const footerError =
            "Failed to fetch dynamically imported module: https://bloomlibrary.org/static/Footer-y2.js";
        const second = preloadError();
        second.payload = new TypeError(footerError);
        reloadForFailedImport(second, browser.deps);
        expect(browser.reloads).toBe(1);
        expect(
            dropChunkErrorWhileReloading(sentryEvent(footerError))
        ).toBeNull();
    });

    it("reports the import's error again when the page is still here after the reload was cancelled", () => {
        reloadForFailedImport(preloadError(), fakeBrowser().deps);
        vi.advanceTimersByTime(10_000);
        const error = sentryEvent(chunkError);
        expect(dropChunkErrorWhileReloading(error)).toBe(error);
    });
});

describe("reloadWhenAChunkFailsToLoad", () => {
    it("reloads when Vite reports a failed import on the window", () => {
        const browser = fakeBrowser();
        reloadWhenAChunkFailsToLoad(browser.deps);
        window.dispatchEvent(preloadError());
        expect(browser.reloads).toBe(1);
    });
});
