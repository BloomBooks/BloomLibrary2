import { describe, it, expect } from "vitest";
import { getStringsFromTranslationFile } from "./GetLocalizations";

// The home page that bloomlibrary.org answers with, through a redirect, for a file Crowdin did
// not give us.
const homePage = '<!DOCTYPE html>\n<html lang="en"><head></head></html>';

describe("getStringsFromTranslationFile", () => {
    it("reads a file in Chrome JSON format", () => {
        expect(
            getStringsFromTranslationFile({
                "topic.Agriculture": { message: "农业", description: "x" },
            })
        ).toEqual({ "topic.Agriculture": "农业" });
    });

    it("treats anything but a JSON object as a file with no translations", () => {
        expect(getStringsFromTranslationFile(homePage)).toEqual({});
        expect(getStringsFromTranslationFile(undefined)).toEqual({});
        expect(getStringsFromTranslationFile(null)).toEqual({});
        expect(getStringsFromTranslationFile([])).toEqual({});
    });
});
