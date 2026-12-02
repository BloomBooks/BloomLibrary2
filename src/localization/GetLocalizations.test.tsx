import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// What each translation file's request has come to, by file name, as useAxios would report it.
let requestsByFile: Record<
    string,
    { loading: boolean; response?: { data: unknown }; error?: unknown }
> = {};
const requestedUrls: string[] = [];

vi.mock("axios-hooks", () => ({
    default: (config: { url: string }, options: { manual: boolean }) => {
        if (!options.manual) requestedUrls.push(config.url);
        const filename = decodeURIComponent(config.url.split("/").pop()!);
        return [requestsByFile[filename] ?? { loading: false }];
    },
}));

const sentryCalls: unknown[] = [];
vi.mock("@sentry/browser", () => ({
    captureException: (e: unknown) => sentryCalls.push(e),
}));

import {
    getStringsFromTranslationFile,
    getTranslation,
    useGetLocalizations,
} from "./GetLocalizations";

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

describe("useGetLocalizations", () => {
    let container: HTMLDivElement;
    let result: ReturnType<typeof useGetLocalizations> | undefined;

    const Probe: React.FunctionComponent<{ lang: string }> = (props) => {
        result = useGetLocalizations(props.lang);
        return null;
    };

    function render(lang: string) {
        act(() => {
            ReactDOM.render(<Probe lang={lang} />, container);
        });
    }

    beforeEach(() => {
        container = document.createElement("div");
        requestsByFile = {};
        requestedUrls.length = 0;
        sentryCalls.length = 0;
        result = undefined;
    });

    afterEach(() => {
        ReactDOM.unmountComponentAtNode(container);
    });

    it("asks for the files of the language without its region", () => {
        render("zh-CN");
        expect(requestedUrls).toContain(
            "/translations/zh/BloomLibrary.org/Code%20Strings.json"
        );
        expect(requestedUrls).toContain(
            "/translations/zh/BloomLibrary.org/Contentful%20Bible%20Terms.json"
        );
    });

    it("asks for nothing in English", () => {
        render("en");
        expect(requestedUrls).toEqual([]);
        expect(result?.closestLanguage).toBe("en");
    });

    it("keeps the other files' translations when one is missing and another fails, without reporting either", () => {
        requestsByFile = {
            "Contentful Bible Terms.json": {
                loading: false,
                response: { data: homePage },
            },
            "Stats Strings.json": {
                loading: false,
                error: { response: { status: 503 } },
            },
            "Topics And Features.json": {
                loading: false,
                response: {
                    data: { "topic.Agriculture": { message: "农业" } },
                },
            },
            "Code Strings.json": {
                loading: false,
                response: { data: { "header.read": { message: "阅读" } } },
            },
        };
        render("zh");
        expect(result?.closestLanguage).toBe("zh");
        expect(result?.stringsForThisLanguage).toEqual({
            "topic.Agriculture": "农业",
            "header.read": "阅读",
        });
        expect(getTranslation("topic.Agriculture", "Agriculture")).toBe("农业");
        expect(getTranslation("stats.title", "Statistics")).toBe("Statistics");
        expect(sentryCalls).toEqual([]);
    });

    it("drops the previous language's translations when the language changes", () => {
        const chineseStats = {
            data: { "stats.title": { message: "统计" } },
        };
        requestsByFile = {
            "Code Strings.json": {
                loading: false,
                response: { data: { "header.read": { message: "阅读" } } },
            },
            "Stats Strings.json": { loading: false, response: chineseStats },
        };
        render("zh");
        requestsByFile = {
            "Code Strings.json": {
                loading: false,
                response: { data: { "header.read": { message: "Lire" } } },
            },
            // useAxios keeps the previous response when the new request fails.
            "Stats Strings.json": {
                loading: false,
                response: chineseStats,
                error: { response: { status: 503 } },
            },
        };
        render("fr");
        expect(result?.stringsForThisLanguage).toEqual({
            "header.read": "Lire",
        });
    });

    it("waits while a file is still loading", () => {
        requestsByFile = { "Code Strings.json": { loading: true } };
        render("fr");
        expect(result?.stringsForThisLanguage).toBeUndefined();
    });
});
