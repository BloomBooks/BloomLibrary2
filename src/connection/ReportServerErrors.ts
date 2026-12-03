import { AxiosError } from "axios";
import * as Sentry from "@sentry/browser";

// Most of the site's queries go through @use-hooks/axios, which on failure just hands the
// component an error, and most components then show nothing. So a query the server rejects
// fails silently: in BL-17086 the Parse server rejected about 750 queries a day for years
// and nobody noticed until someone read its log. This reports every server error (5xx) a
// request gets to Sentry, so a broken query shows up there instead.
//
// We report each distinct failure once per page load. A broken query typically repeats on
// every page that uses it, and Sentry counts users and sessions for us anyway.

const alreadyReported = new Set<string>();

// Just the part of an axios instance we use. @use-hooks/axios carries its own copy of axios,
// with typings from a slightly different version, so we can't name AxiosInstance here.
interface IHasResponseInterceptors {
    interceptors: {
        response: {
            use(
                onFulfilled: undefined,
                onRejected: (error: any) => any
            ): number;
        };
    };
}

export function reportServerErrorsToSentry(instance: IHasResponseInterceptors) {
    instance.interceptors.response.use(undefined, (error: AxiosError) => {
        try {
            reportIfServerError(error);
        } catch (e) {
            // Reporting must never change what the caller sees.
            console.error(e);
        }
        return Promise.reject(error);
    });
}

export function reportIfServerError(error: AxiosError): boolean {
    if (!isServerError(error)) return false;
    const status = error.response!.status;

    const path = getPath(error.config?.url, error.config?.baseURL);
    const serverMessage = getServerMessage(error.response?.data);
    const method = (error.config?.method || "get").toUpperCase();
    const summary = `Server error ${status} from ${method} ${path}${
        serverMessage ? `: ${serverMessage}` : ""
    }`;
    if (alreadyReported.has(summary)) return false;
    alreadyReported.add(summary);

    Sentry.withScope((scope) => {
        // Every report is thrown from this same spot, so Sentry's default grouping (by stack)
        // would put every failing endpoint into one issue. Group by endpoint instead; the
        // serverErrorPath tag keeps the full path.
        scope.setFingerprint([
            "server-error",
            String(status),
            method,
            getEndpoint(path),
        ]);
        scope.setTag("serverErrorStatus", String(status));
        scope.setTag("serverErrorPath", path);
        // The query is what we need to reproduce a failing request. Axios may have it as params,
        // in the url (like "?env=dev"), or, for Parse book queries, in a POST body marked
        // _method:"GET" (see makeBookQueryAxiosParams). We deliberately send neither the headers,
        // which carry the user's session token, nor any other request body: the login calls'
        // bodies carry the user's Firebase token and email.
        scope.setExtra("params", truncate(safeStringify(error.config?.params)));
        scope.setExtra(
            "query",
            truncate(getParseQueryBody(error.config?.data))
        );
        scope.setExtra(
            "urlQuery",
            truncate(getUrlQuery(error.config?.url, error.config?.baseURL))
        );
        scope.setExtra(
            "response",
            truncate(safeStringify(error.response?.data))
        );
        Sentry.captureException(new Error(summary));
    });
    return true;
}

// No response means offline, cancelled, CORS and so on: the user's network, not our server.
// 4xx are often expected (e.g. "object not found") and are handled by the callers.
export function isServerError(error: AxiosError): boolean {
    const status = error?.response?.status;
    return !!status && status >= 500;
}

// Only for tests.
export function forgetReportedServerErrors() {
    alreadyReported.clear();
}

// The host and path, without the query string, which can hold a long "where" clause. The query
// would make every report of one problem look new to the once-per-page-load check.
function getPath(url?: string, baseURL?: string): string {
    if (!url) return "(unknown url)";
    try {
        const u = new URL(url, baseURL || window.location.href);
        return u.host + u.pathname;
    } catch {
        return url.split("?")[0];
    }
}

// The path with what varies per request taken out, so that each status of an endpoint is one
// Sentry issue.
// Every translation file (any language, any file) is just "<host>/translations", and a Parse
// object id, such as a book's id in "parse/classes/books/<id>" or "v1/books/<id>:permissions",
// becomes ":id". A Parse id is 10 letters and digits; we also require a digit or a capital
// letter, so that an all-lowercase word such as "statistics" stays as it is.
function getEndpoint(path: string): string {
    const segments = path.split("/");
    if (segments[1] === "translations") return segments[0] + "/translations";
    return segments
        .map((segment) =>
            segment.replace(/^[A-Za-z0-9]{10}(?=:|$)/, (word) =>
                /[0-9A-Z]/.test(word) ? ":id" : word
            )
        )
        .join("/");
}

// A Parse query sent as a POST with _method:"GET" has only the query in its body.
// Any other body is left out (see above).
function getParseQueryBody(data: unknown): string {
    let body = data;
    if (typeof data === "string") {
        try {
            body = JSON.parse(data);
        } catch {
            return "";
        }
    }
    if (!body || typeof body !== "object") return "";
    const query = body as { _method?: unknown };
    return query._method === "GET" ? safeStringify(query) : "";
}

function getUrlQuery(url?: string, baseURL?: string): string {
    if (!url) return "";
    try {
        return new URL(url, baseURL || window.location.href).search;
    } catch {
        const i = url.indexOf("?");
        return i < 0 ? "" : url.substring(i);
    }
}

// Parse answers with {code, error}; the Azure functions often with a plain string.
function getServerMessage(data: unknown): string {
    if (!data) return "";
    if (typeof data === "string") return truncate(data, 200);
    const d = data as { error?: unknown; message?: unknown };
    const message = d.error ?? d.message;
    return typeof message === "string" ? truncate(message, 200) : "";
}

function safeStringify(value: unknown): string {
    if (value === undefined) return "";
    if (typeof value === "string") return value;
    try {
        return JSON.stringify(value);
    } catch {
        return String(value);
    }
}

function truncate(s: string, max = 2000): string {
    return s.length > max ? s.substring(0, max) + "…" : s;
}
