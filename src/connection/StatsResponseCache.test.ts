import {
    forgetAllStatsAnswers,
    getStatsAnswer,
    makeStatsRequestKey,
    requestStatsOnce,
} from "./StatsResponseCache";

const kOverviewUrl = "https://api.bloomlibrary.org/v1/stats/reading/overview";
const kPerBookUrl = "https://api.bloomlibrary.org/v1/stats/reading/per-book";

// A filter as useCollectionStats builds it: the Parse query for the collection's books, with the
// connection's headers, and the date range.
function makeFilter(options: {
    tag?: string;
    fromDate?: string;
    sessionToken?: string;
}) {
    const where = { tags: options.tag ?? "bookshelf:a" };
    const headers: Record<string, string> = {
        "Content-Type": "text/json",
        "X-Parse-Application-Id": "app-id",
    };
    if (options.sessionToken)
        headers["X-Parse-Session-Token"] = options.sessionToken;
    return {
        parseDBQuery: {
            url: "https://dev-server.bloomlibrary.org/parse/classes/books",
            method: "POST",
            trigger: JSON.stringify(where),
            options: { headers, data: { _method: "GET", where } },
        },
        ...(options.fromDate ? { fromDate: options.fromDate } : {}),
    };
}

describe("makeStatsRequestKey", () => {
    it("gives the same key whether or not the user is signed in", () => {
        expect(
            makeStatsRequestKey(
                kOverviewUrl,
                makeFilter({ sessionToken: "r:1" })
            )
        ).toBe(makeStatsRequestKey(kOverviewUrl, makeFilter({})));
    });

    it("gives a new key for another endpoint, collection or date range", () => {
        const key = makeStatsRequestKey(kOverviewUrl, makeFilter({}));
        expect(makeStatsRequestKey(kPerBookUrl, makeFilter({}))).not.toBe(key);
        expect(
            makeStatsRequestKey(
                kOverviewUrl,
                makeFilter({ tag: "bookshelf:b" })
            )
        ).not.toBe(key);
        expect(
            makeStatsRequestKey(
                kOverviewUrl,
                makeFilter({ fromDate: "2024-01-01" })
            )
        ).not.toBe(key);
    });

    it("leaves the session token in the filter that the request sends", () => {
        const filter = makeFilter({ sessionToken: "r:1" });
        makeStatsRequestKey(kOverviewUrl, filter);
        expect(
            filter.parseDBQuery.options.headers["X-Parse-Session-Token"]
        ).toBe("r:1");
    });
});

describe("requestStatsOnce", () => {
    beforeEach(() => forgetAllStatsAnswers());

    it("sends one request for two callers that ask the same question at once", async () => {
        const send = vi.fn(() => Promise.resolve("answer"));
        const [first, second] = await Promise.all([
            requestStatsOnce("q", send),
            requestStatsOnce("q", send),
        ]);
        expect(send).toHaveBeenCalledTimes(1);
        expect([first, second]).toEqual(["answer", "answer"]);
    });

    it("keeps the answer, so asking again sends nothing", async () => {
        const send = vi.fn(() => Promise.resolve("answer"));
        await requestStatsOnce("q", send);
        expect(getStatsAnswer("q")).toBe("answer");
        expect(await requestStatsOnce("q", send)).toBe("answer");
        expect(send).toHaveBeenCalledTimes(1);
    });

    it("sends another question's request", async () => {
        const send = vi.fn((answer: string) => Promise.resolve(answer));
        await requestStatsOnce("q1", () => send("one"));
        expect(await requestStatsOnce("q2", () => send("two"))).toBe("two");
        expect(send).toHaveBeenCalledTimes(2);
    });

    it("does not keep a failure: asking again sends the request again", async () => {
        const failing = vi.fn(() => Promise.reject(new Error("timeout")));
        await expect(requestStatsOnce("q", failing)).rejects.toThrow("timeout");
        expect(getStatsAnswer("q")).toBeUndefined();

        const succeeding = vi.fn(() => Promise.resolve("answer"));
        expect(await requestStatsOnce("q", succeeding)).toBe("answer");
        expect(succeeding).toHaveBeenCalledTimes(1);
    });
});
