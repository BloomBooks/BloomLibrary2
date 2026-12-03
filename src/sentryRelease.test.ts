import { sentryRelease } from "./sentryRelease";

describe("sentryRelease", () => {
    it("names the commit that was built", () => {
        expect(sentryRelease("0123456789abcdef0123456789abcdef01234567")).toBe(
            "bloomlibrary@0123456789abcdef0123456789abcdef01234567"
        );
    });

    it("is empty for a build with no commit, so no release is sent", () => {
        expect(sentryRelease(undefined)).toBe("");
        expect(sentryRelease("")).toBe("");
    });
});
