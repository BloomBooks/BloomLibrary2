import { describe, it, expect, vi, beforeEach } from "vitest";
import axios, { AxiosError } from "axios";

const captured: Array<{
    message: string;
    tags: Record<string, string>;
    extras: Record<string, unknown>;
    fingerprint?: string[];
}> = [];

vi.mock("@sentry/browser", () => ({
    withScope: (callback: (scope: unknown) => void) => {
        const tags: Record<string, string> = {};
        const extras: Record<string, unknown> = {};
        let fingerprint: string[] | undefined;
        callback({
            setTag: (k: string, v: string) => (tags[k] = v),
            setExtra: (k: string, v: unknown) => (extras[k] = v),
            setFingerprint: (f: string[]) => (fingerprint = f),
        });
        Object.assign(captured[captured.length - 1], {
            tags,
            extras,
            fingerprint,
        });
    },
    captureException: (e: Error) =>
        captured.push({ message: e.message, tags: {}, extras: {} }),
}));

import {
    reportIfServerError,
    reportServerErrorsToSentry,
    forgetReportedServerErrors,
} from "./ReportServerErrors";

function makeError(
    status: number | undefined,
    data?: unknown,
    url = "https://server.bloomlibrary.org/parse/classes/books"
): AxiosError {
    return {
        config: {
            url,
            method: "get",
            params: { where: '{"$or":[]}', count: 1 },
            headers: { "X-Parse-Session-Token": "secret" },
            data:
                '{"authData":{"bloom":{"token":"firebase-jwt","id":"a@b.org"}}}',
        },
        response:
            status === undefined
                ? undefined
                : ({ status, data } as AxiosError["response"]),
        isAxiosError: true,
        name: "Error",
        message: "Request failed",
        toJSON: () => ({}),
    } as AxiosError;
}

describe("reportIfServerError", () => {
    beforeEach(() => {
        captured.length = 0;
        forgetReportedServerErrors();
    });

    it("reports a 500 with the server's message, path and query", () => {
        const reported = reportIfServerError(
            makeError(500, {
                code: 1,
                error: "$or argument must be a non-empty array",
            })
        );
        expect(reported).toBe(true);
        expect(captured).toHaveLength(1);
        expect(captured[0].message).toBe(
            "Server error 500 from GET server.bloomlibrary.org/parse/classes/books: $or argument must be a non-empty array"
        );
        expect(captured[0].tags.serverErrorStatus).toBe("500");
        expect(captured[0].extras.params).toContain('{\\"$or\\":[]}');
    });

    it("keeps a query that is part of the url, but out of the grouping message", () => {
        reportIfServerError(
            makeError(
                500,
                { error: "boom" },
                "https://api.bloomlibrary.org/v1/books/abc:permissions?env=dev"
            )
        );
        expect(captured[0].message).toBe(
            "Server error 500 from GET api.bloomlibrary.org/v1/books/abc:permissions: boom"
        );
        expect(captured[0].extras.urlQuery).toBe("?env=dev");
    });

    it("includes a Parse query sent in a POST body", () => {
        const error = makeError(500, {
            error: "$or argument must be a non-empty array",
        });
        error.config.method = "post";
        error.config.params = undefined;
        error.config.data = JSON.stringify({
            _method: "GET",
            where: { $or: [] },
            count: 1,
        });
        reportIfServerError(error);
        expect(captured[0].message).toBe(
            "Server error 500 from POST server.bloomlibrary.org/parse/classes/books: $or argument must be a non-empty array"
        );
        expect(captured[0].extras.query).toContain('"where":{"$or":[]}');
    });

    it("never sends the session token or the request body", () => {
        reportIfServerError(makeError(500, { error: "boom" }));
        expect(JSON.stringify(captured)).not.toContain("secret");
        expect(JSON.stringify(captured)).not.toContain("firebase-jwt");
        expect(JSON.stringify(captured)).not.toContain("a@b.org");
    });

    it("reports the same failure only once per page load", () => {
        reportIfServerError(makeError(500, { error: "boom" }));
        reportIfServerError(makeError(500, { error: "boom" }));
        reportIfServerError(makeError(502, { error: "boom" }));
        expect(captured.map((c) => c.message)).toEqual([
            "Server error 500 from GET server.bloomlibrary.org/parse/classes/books: boom",
            "Server error 502 from GET server.bloomlibrary.org/parse/classes/books: boom",
        ]);
    });

    it("gives each status of an endpoint its own Sentry issue", () => {
        reportIfServerError(makeError(503, "Service Unavailable"));
        reportIfServerError(makeError(500, "Service Unavailable"));
        expect(captured.map((c) => c.fingerprint)).toEqual([
            [
                "server-error",
                "503",
                "GET",
                "server.bloomlibrary.org/parse/classes/books",
            ],
            [
                "server-error",
                "500",
                "GET",
                "server.bloomlibrary.org/parse/classes/books",
            ],
        ]);
    });

    it("puts one endpoint's failures in one Sentry issue, whatever file or book they were for", () => {
        const urls = [
            "https://bloomlibrary.org/translations/zh/BloomLibrary.org/Code%20Strings.json?x=1",
            "https://bloomlibrary.org/translations/sl/BloomLibrary.org/Contentful%20Bible%20Terms.json",
            "https://server.bloomlibrary.org/parse/classes/books/aB3dE5gH7j",
            "https://server.bloomlibrary.org/parse/classes/books/Zx9Yw8Vu7T",
            "https://api.bloomlibrary.org/v1/books/aB3dE5gH7j:permissions",
            "https://api.bloomlibrary.org/v1/books/q1w2e3r4t5:permissions",
            "https://api.bloomlibrary.org/v1/statistics/stats",
        ];
        for (const url of urls) {
            reportIfServerError(makeError(503, "Service Unavailable", url));
        }
        expect(captured.map((c) => c.fingerprint?.[3])).toEqual([
            "bloomlibrary.org/translations",
            "bloomlibrary.org/translations",
            "server.bloomlibrary.org/parse/classes/books/:id",
            "server.bloomlibrary.org/parse/classes/books/:id",
            "api.bloomlibrary.org/v1/books/:id:permissions",
            "api.bloomlibrary.org/v1/books/:id:permissions",
            // a ten-letter word is not an id
            "api.bloomlibrary.org/v1/statistics/stats",
        ]);
        // The full path, without the query, is still there to see which file failed.
        expect(captured[0].tags.serverErrorPath).toBe(
            "bloomlibrary.org/translations/zh/BloomLibrary.org/Code%20Strings.json"
        );
    });

    it("ignores client errors and failures with no response", () => {
        expect(reportIfServerError(makeError(404, { error: "nope" }))).toBe(
            false
        );
        expect(reportIfServerError(makeError(undefined))).toBe(false);
        expect(captured).toHaveLength(0);
    });

    it("leaves the caller's error unchanged when installed as an interceptor", async () => {
        const instance = axios.create();
        reportServerErrorsToSentry(instance);
        const error = makeError(503, "Service Unavailable");
        instance.defaults.adapter = () => Promise.reject(error);
        await expect(instance.get("/anything")).rejects.toBe(error);
        expect(captured.map((c) => c.message)).toEqual([
            "Server error 503 from GET server.bloomlibrary.org/parse/classes/books: Service Unavailable",
        ]);
    });
});
