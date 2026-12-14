import {
    addDownloadToken,
    createDownloadSessionManager,
    DownloadSessionRejectedError,
    IDownloadSessionDeps,
    kExpiryMarginMs,
    kMaxSessionMs,
    kSessionRequestTimeoutMs,
} from "./DownloadSession";

const start = Date.parse("2026-12-14T12:00:00Z");
const anHourLater = new Date(start + 60 * 60 * 1000).toISOString();

function jsonResponse(status: number, body: unknown): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
    });
}

const kToken = "acct=site&exp=1765717200&sig=abc";

// download-session's answer when it grants a token.
function granted(expiresAt: unknown, token: string = kToken): Response {
    return jsonResponse(200, { token, expiresAt });
}

function setup(responses: Array<() => Promise<Response>>) {
    let now = start;
    const getToken = vi.fn(() => Promise.resolve("XXXX.DUMMY.TOKEN.XXXX"));
    const post = vi.fn((_body: string) => {
        const next = responses.shift();
        if (!next) throw new Error("unexpected post");
        return next();
    });
    const deps: IDownloadSessionDeps = { getToken, post, now: () => now };
    return {
        manager: createDownloadSessionManager(deps),
        getToken,
        post,
        setNow: (ms: number) => {
            now = ms;
        },
    };
}

describe("download session", () => {
    it("gets a download token with a Turnstile token when there is none", async () => {
        const { manager, getToken, post } = setup([
            () => Promise.resolve(granted(anHourLater)),
        ]);
        expect(await manager.ensure()).toBe(kToken);
        expect(getToken).toHaveBeenCalledTimes(1);
        expect(JSON.parse(post.mock.calls[0][0])).toEqual({
            turnstileToken: "XXXX.DUMMY.TOKEN.XXXX",
        });
        expect(manager.hasFreshSession()).toBe(true);
    });

    it("reuses an unexpired session without asking again", async () => {
        const { manager, getToken, post, setNow } = setup([
            () => Promise.resolve(granted(anHourLater)),
        ]);
        await manager.ensure();
        setNow(start + 30 * 60 * 1000);
        expect(await manager.ensure()).toBe(kToken);
        expect(getToken).toHaveBeenCalledTimes(1);
        expect(post).toHaveBeenCalledTimes(1);
    });

    it("gets a new session once the old one is within the margin of expiring", async () => {
        const { manager, post, setNow } = setup([
            () => Promise.resolve(granted(anHourLater)),
            () =>
                Promise.resolve(
                    granted(
                        new Date(start + 2 * 60 * 60 * 1000).toISOString(),
                        "acct=site&exp=2&sig=def"
                    )
                ),
        ]);
        await manager.ensure();
        setNow(Date.parse(anHourLater) - kExpiryMarginMs + 1);
        expect(manager.hasFreshSession()).toBe(false);
        expect(await manager.ensure()).toBe("acct=site&exp=2&sig=def");
        expect(post).toHaveBeenCalledTimes(2);
        expect(manager.hasFreshSession()).toBe(true);
    });

    it("doesn't trust an expiresAt beyond the session's lifetime (a device clock that is behind)", async () => {
        const { manager, post, setNow } = setup([
            () =>
                Promise.resolve(
                    // The server's clock is a day ahead of this device's.
                    granted(
                        new Date(
                            Date.parse(anHourLater) + 24 * 60 * 60 * 1000
                        ).toISOString()
                    )
                ),
            () => Promise.resolve(granted(anHourLater)),
        ]);
        await manager.ensure();
        setNow(start + kMaxSessionMs - kExpiryMarginMs + 1);
        expect(manager.hasFreshSession()).toBe(false);
        await manager.ensure();
        expect(post).toHaveBeenCalledTimes(2);
    });

    it("rejects with DownloadSessionRejectedError on 403 and keeps no session", async () => {
        const { manager } = setup([
            () => Promise.resolve(jsonResponse(403, { error: "bad token" })),
        ]);
        await expect(manager.ensure()).rejects.toBeInstanceOf(
            DownloadSessionRejectedError
        );
        expect(manager.hasFreshSession()).toBe(false);
    });

    it("rejects with a plain error on other failures, and tries again next time", async () => {
        const { manager, post } = setup([
            () => Promise.resolve(jsonResponse(500, {})),
            () => Promise.reject(new TypeError("Failed to fetch")),
            () => Promise.resolve(granted(anHourLater)),
        ]);
        const first = manager.ensure();
        await expect(first).rejects.toThrow(/500/);
        await expect(first).rejects.not.toBeInstanceOf(
            DownloadSessionRejectedError
        );
        await expect(manager.ensure()).rejects.toThrow("Failed to fetch");
        await manager.ensure();
        expect(post).toHaveBeenCalledTimes(3);
        expect(manager.hasFreshSession()).toBe(true);
    });

    it("fails without posting when Turnstile gives no token", async () => {
        const { manager, getToken, post } = setup([]);
        getToken.mockImplementationOnce(() =>
            Promise.reject(new Error("Turnstile error 110200"))
        );
        await expect(manager.ensure()).rejects.toThrow("110200");
        expect(post).not.toHaveBeenCalled();
    });

    it("lets downloads that start together share one request", async () => {
        let answer: (r: Response) => void = () => {};
        const { manager, getToken, post } = setup([
            () =>
                new Promise<Response>((resolve) => {
                    answer = resolve;
                }),
        ]);
        const downloads = [
            manager.ensure(),
            manager.ensure(),
            manager.ensure(),
        ];
        await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
        answer(granted(anHourLater));
        expect(await Promise.all(downloads)).toEqual([kToken, kToken, kToken]);
        expect(getToken).toHaveBeenCalledTimes(1);
        expect(post).toHaveBeenCalledTimes(1);
    });

    it("gives up on a request that stalls, so a later download can try again", async () => {
        vi.useFakeTimers();
        try {
            const { manager, post } = setup([
                () => new Promise<Response>(() => {}),
                () => Promise.resolve(granted(anHourLater)),
            ]);
            const stalled = manager.ensure();
            const outcome = expect(stalled).rejects.toThrow(/took over/);
            await vi.advanceTimersByTimeAsync(kSessionRequestTimeoutMs + 1);
            await outcome;
            await manager.ensure();
            expect(post).toHaveBeenCalledTimes(2);
            expect(manager.hasFreshSession()).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });

    it("lets downloads that start together share one failure", async () => {
        const { manager, post } = setup([
            () => Promise.resolve(jsonResponse(403, {})),
        ]);
        const results = await Promise.allSettled([
            manager.ensure(),
            manager.ensure(),
        ]);
        expect(results.map((r) => r.status)).toEqual(["rejected", "rejected"]);
        expect(post).toHaveBeenCalledTimes(1);
    });

    it("uses a token whose answer has no usable expiresAt once, and asks again next time", async () => {
        const { manager, post } = setup([
            () => Promise.resolve(granted(undefined)),
            () => Promise.resolve(granted("soon")),
        ]);
        expect(await manager.ensure()).toBe(kToken);
        expect(manager.hasFreshSession()).toBe(false);
        expect(await manager.ensure()).toBe(kToken);
        expect(post).toHaveBeenCalledTimes(2);
    });

    it("fails, keeping no session, when a 200 answer has no token", async () => {
        const { manager } = setup([
            () =>
                Promise.resolve(jsonResponse(200, { expiresAt: anHourLater })),
        ]);
        await expect(manager.ensure()).rejects.toThrow(/without a token/);
        expect(manager.hasFreshSession()).toBe(false);
    });
});

describe("addDownloadToken", () => {
    const fs = "https://api.bloomlibrary.org/v1/fs/harvest/abc/Book.bloompub";
    it("keeps the URL's own parameters and adds the token after them", () => {
        expect(
            addDownloadToken(`${fs}?v=1700000000000&download=1`, kToken)
        ).toBe(`${fs}?v=1700000000000&download=1&${kToken}`);
    });
    it("starts the query when the URL has none", () => {
        expect(addDownloadToken(fs, kToken)).toBe(`${fs}?${kToken}`);
    });
    it("treats a token given with a leading ? or & as the same query string", () => {
        expect(addDownloadToken(`${fs}?download=1`, `?${kToken}`)).toBe(
            `${fs}?download=1&${kToken}`
        );
        expect(addDownloadToken(`${fs}?download=1`, `&${kToken}`)).toBe(
            `${fs}?download=1&${kToken}`
        );
    });
});
