import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// What useAxios reports for each translation file, by file name. A response or error answers
// the url being requested unless it names another url (one left from an earlier request).
interface IAnswer {
    url?: string;
    data?: unknown;
    status?: number;
}
let requestsByFile: Record<
    string,
    { loading?: boolean; response?: IAnswer; error?: IAnswer }
> = {};
const requestedUrls: string[] = [];
const cacheOptions: unknown[] = [];

vi.mock("axios-hooks", () => ({
    default: (
        config: { url: string },
        options: { manual: boolean; useCache?: boolean }
    ) => {
        if (!options.manual) requestedUrls.push(config.url);
        cacheOptions.push(options.useCache);
        const filename = decodeURIComponent(config.url.split("/").pop()!);
        // A file the test does not mention has come back with no strings.
        const r = requestsByFile[filename] ?? { response: { data: {} } };
        const asAxios = (a?: IAnswer) =>
            a && {
                data: a.data,
                config: { url: a.url ?? config.url },
                response: a.status ? { status: a.status } : undefined,
            };
        return [
            {
                loading: !!r.loading,
                response: asAxios(r.response),
                error: asAxios(r.error),
            },
        ];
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
        // toStrictEqual, because reading these as a file gives keys whose value is undefined,
        // which toEqual would not see.
        expect(getStringsFromTranslationFile(homePage)).toStrictEqual({});
        expect(getStringsFromTranslationFile(undefined)).toStrictEqual({});
        expect(getStringsFromTranslationFile(null)).toStrictEqual({});
        expect(getStringsFromTranslationFile(["x"])).toStrictEqual({});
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
        cacheOptions.length = 0;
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

    it("keeps the other files' translations when one is missing and another fails", () => {
        requestsByFile = {
            "Contentful Bible Terms.json": { response: { data: homePage } },
            "Stats Strings.json": { error: { status: 503 } },
            "Topics And Features.json": {
                response: {
                    data: { "topic.Agriculture": { message: "农业" } },
                },
            },
            "Code Strings.json": {
                response: { data: { "header.read": { message: "阅读" } } },
            },
        };
        render("zh");
        expect(result?.closestLanguage).toBe("zh");
        expect(result?.stringsForThisLanguage).toStrictEqual({
            "topic.Agriculture": "农业",
            "header.read": "阅读",
        });
        expect(getTranslation("topic.Agriculture", "Agriculture")).toBe("农业");
        expect(getTranslation("stats.title", "Statistics")).toBe("Statistics");
    });

    it("reports a file that fails other than with a server error, once", () => {
        requestsByFile = {
            "Code Strings.json": { error: { status: 403 } },
            "Stats Strings.json": { error: { status: 503 } },
        };
        render("de");
        render("de");
        // The 503 has gone to Sentry from ReportServerErrors already.
        expect(sentryCalls).toHaveLength(1);
        expect(sentryCalls[0]).toMatchObject({ response: { status: 403 } });
        expect(result?.stringsForThisLanguage).toStrictEqual({});
    });

    it("waits rather than use the previous language's files when the language changes", () => {
        // Until useAxios starts the new request, it still holds the Chinese response.
        requestsByFile = {
            "Code Strings.json": {
                response: {
                    url:
                        "/translations/zh/BloomLibrary.org/Code%20Strings.json",
                    data: { "header.read": { message: "阅读" } },
                },
            },
        };
        render("fr");
        expect(result?.stringsForThisLanguage).toBeUndefined();
    });

    it("drops a file whose request failed, though useAxios still holds an earlier response", () => {
        requestsByFile = {
            "Stats Strings.json": {
                response: {
                    url:
                        "/translations/zh/BloomLibrary.org/Stats%20Strings.json",
                    data: { "stats.title": { message: "统计" } },
                },
                error: { status: 503 },
            },
        };
        render("fr");
        expect(result?.stringsForThisLanguage).toStrictEqual({});
    });

    it("never takes a file from useAxios's cache, whose responses lack the url they answer", () => {
        // Otherwise going back to a language already loaded would wait for good.
        render("zh");
        expect(cacheOptions).not.toHaveLength(0);
        expect(cacheOptions.every((useCache) => useCache === false)).toBe(true);
    });

    it("waits while a file is still loading", () => {
        requestsByFile = { "Code Strings.json": { loading: true } };
        render("fr");
        expect(result?.stringsForThisLanguage).toBeUndefined();
    });
});
