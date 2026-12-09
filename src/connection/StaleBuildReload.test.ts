import { describe, it, expect, afterEach } from "vitest";
import {
    dropEventsWhileReloading,
    IReloadDependencies,
    reloadForFailedImport,
    resetStaleBuildReloadForTests,
} from "./StaleBuildReload";

// A sessionStorage, a reload that is only counted, and a clock the test sets.
interface IFakeBrowser {
    reloads: number;
    time: number;
    deps: IReloadDependencies;
}
function fakeBrowser(): IFakeBrowser {
    const stored = new Map<string, string>();
    const browser: IFakeBrowser = {
        reloads: 0,
        time: 1_000_000,
        deps: {
            getStorage: () => ({
                getItem: (k: string) => stored.get(k) ?? null,
                setItem: (k: string, v: string) => void stored.set(k, v),
            }),
            reload: () => browser.reloads++,
            now: () => browser.time,
        },
    };
    return browser;
}

function preloadError() {
    return new Event("vite:preloadError", { cancelable: true });
}

describe("reloadForFailedImport", () => {
    afterEach(() => resetStaleBuildReloadForTests());

    it("reloads the page and keeps Vite from throwing the import's error", () => {
        const browser = fakeBrowser();
        const event = preloadError();
        expect(reloadForFailedImport(event, browser.deps)).toBe(true);
        expect(browser.reloads).toBe(1);
        expect(event.defaultPrevented).toBe(true);
        expect(dropEventsWhileReloading({})).toBeNull();
    });

    it("lets the error through, rather than reload again, when a reload did not help", () => {
        const browser = fakeBrowser();
        reloadForFailedImport(preloadError(), browser.deps);
        resetStaleBuildReloadForTests(); // the reloaded page starts afresh
        browser.time += 30_000;
        const event = preloadError();
        expect(reloadForFailedImport(event, browser.deps)).toBe(false);
        expect(browser.reloads).toBe(1);
        expect(event.defaultPrevented).toBe(false);
        const sentryEvent = {};
        expect(dropEventsWhileReloading(sentryEvent)).toBe(sentryEvent);
    });

    it("reloads again for a failure long after the last reload", () => {
        const browser = fakeBrowser();
        reloadForFailedImport(preloadError(), browser.deps);
        browser.time += 61_000;
        expect(reloadForFailedImport(preloadError(), browser.deps)).toBe(true);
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
        expect(reloadForFailedImport(event, browser.deps)).toBe(false);
        expect(browser.reloads).toBe(0);
        expect(event.defaultPrevented).toBe(false);
    });
});
