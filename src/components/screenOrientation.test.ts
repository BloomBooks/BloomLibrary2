import { afterEach, describe, expect, it, vi } from "vitest";
import { unlockScreenOrientation } from "./screenOrientation";

function setOrientation(orientation: unknown) {
    Object.defineProperty(window.screen, "orientation", {
        value: orientation,
        configurable: true,
    });
}

describe("unlockScreenOrientation", () => {
    afterEach(() => {
        setOrientation(undefined);
    });

    it("does nothing when screen.orientation is missing", () => {
        setOrientation(undefined);
        expect(() => unlockScreenOrientation()).not.toThrow();
    });

    it("does nothing when screen.orientation has no unlock (iOS Safari)", () => {
        setOrientation({ type: "portrait-primary" });
        expect(() => unlockScreenOrientation()).not.toThrow();
    });

    it("swallows an error thrown by unlock", () => {
        setOrientation({
            unlock: () => {
                throw new DOMException("not supported", "NotSupportedError");
            },
        });
        expect(() => unlockScreenOrientation()).not.toThrow();
    });

    it("unlocks where unlock is supported", () => {
        const unlock = vi.fn();
        setOrientation({ unlock });
        unlockScreenOrientation();
        expect(unlock).toHaveBeenCalledTimes(1);
    });
});
