import {
    getTurnstileSiteKey,
    getTurnstileToken,
    kAlwaysPassesTestSiteKey,
} from "./Turnstile";

// A stand-in for Cloudflare's turnstile object: each render answers through the callback that
// `answer` names.
function fakeTurnstile(
    answer: "callback" | "error-callback" | "expired-callback"
) {
    const fake = {
        render: vi.fn(
            (container: HTMLElement, options: Record<string, any>) => {
                expect(document.body.contains(container)).toBe(true);
                setTimeout(() =>
                    options[answer](
                        answer === "callback" ? "a-token" : "110200"
                    )
                );
                return "widget-1";
            }
        ),
        remove: vi.fn(),
    };
    window.turnstile = fake;
    return fake;
}

describe("getTurnstileToken", () => {
    afterEach(() => {
        delete window.turnstile;
    });

    it("renders the widget with the site key, resolves its token, and cleans up", async () => {
        const fake = fakeTurnstile("callback");
        const before = document.body.childElementCount;
        await expect(getTurnstileToken("site-key")).resolves.toBe("a-token");
        expect(fake.render.mock.calls[0][1].sitekey).toBe("site-key");
        expect(fake.remove).toHaveBeenCalledWith("widget-1");
        expect(document.body.childElementCount).toBe(before);
    });

    it.each(["error-callback", "expired-callback"] as const)(
        "rejects and cleans up on %s",
        async (answer) => {
            const fake = fakeTurnstile(answer);
            const before = document.body.childElementCount;
            await expect(getTurnstileToken("site-key")).rejects.toThrow();
            expect(fake.remove).toHaveBeenCalledWith("widget-1");
            expect(document.body.childElementCount).toBe(before);
        }
    );
});

describe("getTurnstileSiteKey", () => {
    it("uses the always-passes test key off bloomlibrary.org", () => {
        expect(getTurnstileSiteKey("localhost")).toBe(kAlwaysPassesTestSiteKey);
        expect(getTurnstileSiteKey("notbloomlibrary.org")).toBe(
            kAlwaysPassesTestSiteKey
        );
    });
});
