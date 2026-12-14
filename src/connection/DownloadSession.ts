// api.bloomlibrary.org serves a book file (/v1/fs, see FsUrl.ts) only to a request that carries a
// download token in its query string. The site gets one by proving with Cloudflare Turnstile that
// it is a real browser:
//   POST {api}/download-session  {"turnstileToken": "..."}
//   200 {"token": "<query string, e.g. acct=site&exp=...&sig=...>", "expiresAt": "<ISO time>"},
//   or 403 when the Turnstile token is rejected.
// The token goes in the download URL itself (see addDownloadToken), not in a cookie, so it also
// reaches downloads that leave the browser: Bloom Reader's and Story Producer's in-app downloads
// (Android's DownloadManager) and downloads from an embedded library in another site's iframe.

import { getBloomApiUrl } from "./ApiConnection";
import { getTurnstileToken } from "./Turnstile";

// A session this close to expiring is renewed first, so it can't expire while a download starts.
export const kExpiryMarginMs = 60 * 1000;

// A token lasts about an hour. A device whose clock is behind the server's would otherwise see an
// expiresAt far in the future and keep using an expired token, so we never count on a session for
// longer than this after it was granted.
export const kMaxSessionMs = 60 * 60 * 1000;

// How long the download-session request (its answer and body) may take before it counts as failed,
// so a stalled request can't hold up this download and every later one that shares it.
export const kSessionRequestTimeoutMs = 15 * 1000;

// The API worker rejected the Turnstile token (403). Other failures are plain Errors.
export class DownloadSessionRejectedError extends Error {
    constructor() {
        super("The download session request was rejected");
        this.name = "DownloadSessionRejectedError";
    }
}

export interface IDownloadSessionDeps {
    getToken: () => Promise<string>;
    // Posts to download-session and returns the response.
    post: (body: string) => Promise<Response>;
    now: () => number;
}

export interface IDownloadSessionManager {
    // Resolves with an unexpired download token, getting one if needed. Downloads that start while
    // a request is under way share it.
    ensure(): Promise<string>;
    hasFreshSession(): boolean;
}

export function createDownloadSessionManager(
    deps: IDownloadSessionDeps
): IDownloadSessionManager {
    // The current token and when it expires, by this device's clock.
    let session: { token: string; expiresAtMs: number } | undefined;
    let pending: Promise<string> | undefined;

    const hasFreshSession = () =>
        session !== undefined &&
        session.expiresAtMs - kExpiryMarginMs > deps.now();

    async function requestSession(): Promise<string> {
        const turnstileToken = await deps.getToken();
        // Turnstile has its own time limits, and may be waiting for the user; only the request to
        // the API is timed here.
        return withTimeout(
            postTurnstileToken(turnstileToken),
            kSessionRequestTimeoutMs
        );
    }

    async function postTurnstileToken(turnstileToken: string): Promise<string> {
        const response = await deps.post(JSON.stringify({ turnstileToken }));
        if (response.status === 403) throw new DownloadSessionRejectedError();
        if (!response.ok)
            throw new Error(
                `download-session answered ${response.status} ${response.statusText}`
            );
        const body = await response.json();
        const token = body?.token;
        if (typeof token !== "string" || !token)
            throw new Error("download-session answered without a token");
        const serverExpiry = Date.parse(body.expiresAt);
        // Without a usable expiresAt the token still serves this download, but we can't tell when
        // it expires, so the next download asks again.
        session = isNaN(serverExpiry)
            ? undefined
            : {
                  token,
                  expiresAtMs: Math.min(
                      serverExpiry,
                      deps.now() + kMaxSessionMs
                  ),
              };
        return token;
    }

    function ensure(): Promise<string> {
        if (session && hasFreshSession()) return Promise.resolve(session.token);
        if (!pending) {
            pending = requestSession().finally(() => {
                pending = undefined;
            });
        }
        return pending;
    }

    return { ensure, hasFreshSession };
}

// Adds a download token (an opaque query string, as download-session gives it) to a /v1/fs URL,
// keeping the URL's own parameters (v=, download=1, ...).
export function addDownloadToken(url: string, token: string): string {
    const query = token.replace(/^[?&]+/, "");
    if (!query) return url;
    const separator = !url.includes("?")
        ? "?"
        : url.endsWith("?") || url.endsWith("&")
        ? ""
        : "&";
    return `${url}${separator}${query}`;
}

// Not AbortController: Chrome 64, which the site supports, doesn't have it.
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(
            () => reject(new Error(`download-session took over ${ms} ms`)),
            ms
        );
        promise.then(
            (value) => {
                clearTimeout(timer);
                resolve(value);
            },
            (error) => {
                clearTimeout(timer);
                reject(error);
            }
        );
    });
}

const downloadSession = createDownloadSessionManager({
    getToken: getTurnstileToken,
    post: (body) =>
        fetch(`${getBloomApiUrl()}/download-session`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body,
        }),
    now: Date.now,
});

export const ensureDownloadSession = downloadSession.ensure;
