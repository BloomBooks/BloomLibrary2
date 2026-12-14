import {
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
    it("gets a session with a Turnstile token when there is none", async () => {
        const { manager, getToken, post } = setup([
            () =>
                Promise.resolve(jsonResponse(200, { expiresAt: anHourLater })),
        ]);
        await manager.ensure();
        expect(getToken).toHaveBeenCalledTimes(1);
        expect(JSON.parse(post.mock.calls[0][0])).toEqual({
            turnstileToken: "XXXX.DUMMY.TOKEN.XXXX",
        });
        expect(manager.hasFreshSession()).toBe(true);
    });

    it("reuses an unexpired session without asking again", async () => {
        const { manager, getToken, post, setNow } = setup([
            () =>
                Promise.resolve(jsonResponse(200, { expiresAt: anHourLater })),
        ]);
        await manager.ensure();
        setNow(start + 30 * 60 * 1000);
        await manager.ensure();
        expect(getToken).toHaveBeenCalledTimes(1);
        expect(post).toHaveBeenCalledTimes(1);
    });

    it("gets a new session once the old one is within the margin of expiring", async () => {
        const { manager, post, setNow } = setup([
            () =>
                Promise.resolve(jsonResponse(200, { expiresAt: anHourLater })),
            () =>
                Promise.resolve(
                    jsonResponse(200, {
                        expiresAt: new Date(
                            start + 2 * 60 * 60 * 1000
                        ).toISOString(),
                    })
                ),
        ]);
        await manager.ensure();
        setNow(Date.parse(anHourLater) - kExpiryMarginMs + 1);
        expect(manager.hasFreshSession()).toBe(false);
        await manager.ensure();
        expect(post).toHaveBeenCalledTimes(2);
        expect(manager.hasFreshSession()).toBe(true);
    });

    it("doesn't trust an expiresAt beyond the session's lifetime (a device clock that is behind)", async () => {
        const { manager, post, setNow } = setup([
            () =>
                Promise.resolve(
                    // The server's clock is a day ahead of this device's.
                    jsonResponse(200, {
                        expiresAt: new Date(
                            Date.parse(anHourLater) + 24 * 60 * 60 * 1000
                        ).toISOString(),
                    })
                ),
            () =>
                Promise.resolve(jsonResponse(200, { expiresAt: anHourLater })),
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
            () =>
                Promise.resolve(jsonResponse(200, { expiresAt: anHourLater })),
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
        answer(jsonResponse(200, { expiresAt: anHourLater }));
        await Promise.all(downloads);
        expect(getToken).toHaveBeenCalledTimes(1);
        expect(post).toHaveBeenCalledTimes(1);
    });

    it("gives up on a request that stalls, so a later download can try again", async () => {
        vi.useFakeTimers();
        try {
            const { manager, post } = setup([
                () => new Promise<Response>(() => {}),
                () =>
                    Promise.resolve(
                        jsonResponse(200, { expiresAt: anHourLater })
                    ),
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

    it("asks again next time when the answer has no usable expiresAt", async () => {
        const { manager, post } = setup([
            () => Promise.resolve(jsonResponse(200, {})),
            () => Promise.resolve(jsonResponse(200, { expiresAt: "soon" })),
        ]);
        await manager.ensure();
        expect(manager.hasFreshSession()).toBe(false);
        await manager.ensure();
        expect(post).toHaveBeenCalledTimes(2);
    });
});
