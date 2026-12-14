// api.bloomlibrary.org serves a book file (/v1/fs, see FsUrl.ts) to a browser only when the request
// carries its download cookie: a signed, HttpOnly cookie on .bloomlibrary.org that lasts about an
// hour. The site gets one by proving with Cloudflare Turnstile that it is a real browser:
//   POST {api}/download-session  {"turnstileToken": "..."}  (credentials: include)
//   200 {"expiresAt": "<ISO time>"} plus Set-Cookie, or 403 when the token is rejected.
// The site can't read an HttpOnly cookie, so it keeps expiresAt to know when to get a new one.
// Download links keep their URLs: the browser sends the cookie when it follows them.

import { getBloomApiUrl } from "./ApiConnection";
import { getTurnstileToken } from "./Turnstile";

// A session this close to expiring is renewed first, so it can't expire while a download starts.
export const kExpiryMarginMs = 60 * 1000;

// The cookie lasts about an hour. A device whose clock is behind the server's would otherwise see
// an expiresAt far in the future and keep using an expired cookie, so we never count on a session
// for longer than this after it was granted.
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
    // Resolves once the browser has an unexpired download cookie, getting one if needed.
    // Downloads that start while a request is under way share it.
    ensure(): Promise<void>;
    hasFreshSession(): boolean;
}

export function createDownloadSessionManager(
    deps: IDownloadSessionDeps
): IDownloadSessionManager {
    // When the session expires, by this device's clock.
    let expiresAtMs: number | undefined;
    let pending: Promise<void> | undefined;

    const hasFreshSession = () =>
        expiresAtMs !== undefined && expiresAtMs - kExpiryMarginMs > deps.now();

    async function requestSession(): Promise<void> {
        const token = await deps.getToken();
        // Turnstile has its own time limits, and may be waiting for the user; only the request to
        // the API is timed here.
        await withTimeout(postToken(token), kSessionRequestTimeoutMs);
    }

    async function postToken(token: string): Promise<void> {
        const response = await deps.post(
            JSON.stringify({ turnstileToken: token })
        );
        if (response.status === 403) throw new DownloadSessionRejectedError();
        if (!response.ok)
            throw new Error(
                `download-session answered ${response.status} ${response.statusText}`
            );
        const body = await response.json();
        const serverExpiry = Date.parse(body?.expiresAt);
        // Without a usable expiresAt the cookie may still be set, but we can't tell when it
        // expires, so the next download asks again.
        const grantedAt = deps.now();
        expiresAtMs = isNaN(serverExpiry)
            ? undefined
            : Math.min(serverExpiry, grantedAt + kMaxSessionMs);
    }

    function ensure(): Promise<void> {
        if (hasFreshSession()) return Promise.resolve();
        if (!pending) {
            pending = requestSession().finally(() => {
                pending = undefined;
            });
        }
        return pending;
    }

    return { ensure, hasFreshSession };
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
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body,
        }),
    now: Date.now,
});

export const ensureDownloadSession = downloadSession.ensure;
