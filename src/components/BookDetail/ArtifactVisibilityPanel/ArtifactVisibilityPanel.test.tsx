import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { Book } from "../../../model/Book";
import { ArtifactType, getArtifactUrl } from "../ArtifactHelper";
import { getPanelUrl } from "./ArtifactVisibilityPanel";
import {
    IDownloadToken,
    kDownloadTokenRefreshMs,
    useDownloadToken,
} from "../BookDownload";

const kToken = "acct=site&exp=1765717200&sig=abc";

function makeBook(): Book {
    const book = new Book();
    book.id = "gxa5xS0Jk4";
    book.baseUrl =
        "https://s3.amazonaws.com/BloomLibraryBooks/gxa5xS0Jk4%2f1794605671678%2fFox%2f";
    book.harvestState = "Done";
    book.bloomPUBVersion = 1;
    book.title = "Fox";
    book.lastUploadedDate = new Date("2025-03-04T05:06:07.890Z");
    book.harvestStartedAt = { iso: "2025-03-05T01:02:03.456Z" };
    return book;
}

describe("getPanelUrl", () => {
    const book = makeBook();
    const ready = { pending: false, token: kToken };

    it.each([
        ArtifactType.pdf,
        ArtifactType.epub,
        ArtifactType.bloomReader,
        ArtifactType.bloomSource,
    ])("adds the download token to the %s file's link", (type) => {
        expect(getPanelUrl(book, type, ready)).toBe(
            `${getArtifactUrl(book, type)}&${kToken}`
        );
    });

    it.each([ArtifactType.readOnline, ArtifactType.shellbook])(
        "leaves the %s link alone, even while the token is on its way",
        (type) => {
            expect(getPanelUrl(book, type, ready)).toBe(
                getArtifactUrl(book, type)
            );
            expect(getPanelUrl(book, type, { pending: true })).toBe(
                getArtifactUrl(book, type)
            );
        }
    );

    it("gives a file no link to follow while the token is on its way", () => {
        expect(
            getPanelUrl(book, ArtifactType.pdf, { pending: true })
        ).toBeUndefined();
    });

    it("links a file without a token when none could be had", () => {
        expect(getPanelUrl(book, ArtifactType.pdf, { pending: false })).toBe(
            getArtifactUrl(book, ArtifactType.pdf)
        );
    });

    it("gives no link for a file that has no URL, even with a token", () => {
        const noName = makeBook();
        noName.baseUrl = "";
        expect(getPanelUrl(noName, ArtifactType.pdf, ready)).toBe("");
    });
});

describe("useDownloadToken", () => {
    function renderHook(ensure: () => Promise<string>, enabled = true) {
        const seen: IDownloadToken[] = [];
        const Probe: React.FunctionComponent = () => {
            seen.push(useDownloadToken(enabled, ensure));
            return null;
        };
        const container = document.createElement("div");
        act(() => {
            ReactDOM.render(<Probe />, container);
        });
        const last = () => seen[seen.length - 1];
        // React 17 runs effect cleanups after unmount returns; act() runs them now.
        const unmount = () =>
            act(() => {
                ReactDOM.unmountComponentAtNode(container);
            });
        return { seen, last, unmount };
    }

    it("gets the token as soon as it mounts, before any click", async () => {
        const ensure = vi.fn(() => Promise.resolve(kToken));
        const { last, unmount } = renderHook(ensure);
        expect(ensure).toHaveBeenCalledTimes(1);
        expect(last()).toEqual({ pending: true, token: undefined });
        await act(async () => {
            await Promise.resolve();
        });
        expect(last()).toEqual({ pending: false, token: kToken });
        unmount();
    });

    it("renews the token while the panel stays open, and stops once it closes", async () => {
        vi.useFakeTimers();
        try {
            const renewed = "acct=site&exp=1765720800&sig=def";
            const ensure = vi
                .fn<() => Promise<string>>()
                .mockResolvedValueOnce(kToken)
                .mockResolvedValue(renewed);
            const { last, unmount } = renderHook(ensure);
            await act(async () => {
                await Promise.resolve();
            });
            expect(last().token).toBe(kToken);
            await act(async () => {
                vi.advanceTimersByTime(kDownloadTokenRefreshMs);
                await Promise.resolve();
            });
            expect(ensure).toHaveBeenCalledTimes(2);
            expect(last().token).toBe(renewed);
            unmount();
            vi.advanceTimersByTime(kDownloadTokenRefreshMs * 3);
            expect(ensure).toHaveBeenCalledTimes(2);
        } finally {
            vi.useRealTimers();
        }
    });

    it("keeps the token it has when a renewal fails, and stops asking", async () => {
        vi.useFakeTimers();
        vi.spyOn(console, "warn").mockImplementation(() => {});
        try {
            const ensure = vi
                .fn<() => Promise<string>>()
                .mockResolvedValueOnce(kToken)
                .mockRejectedValue(new Error("network"));
            const { last, unmount } = renderHook(ensure);
            await act(async () => {
                await Promise.resolve();
            });
            await act(async () => {
                vi.advanceTimersByTime(kDownloadTokenRefreshMs);
                await Promise.resolve();
            });
            expect(ensure).toHaveBeenCalledTimes(2);
            expect(last()).toEqual({ pending: false, token: kToken });
            vi.advanceTimersByTime(kDownloadTokenRefreshMs * 3);
            expect(ensure).toHaveBeenCalledTimes(2);
            unmount();
        } finally {
            vi.useRealTimers();
            vi.restoreAllMocks();
        }
    });

    it("asks for no token while disabled (a book with no harvested files)", async () => {
        const ensure = vi.fn(() => Promise.resolve(kToken));
        const { seen, unmount } = renderHook(ensure, false);
        await act(async () => {
            await Promise.resolve();
        });
        expect(ensure).not.toHaveBeenCalled();
        expect(seen.every((t) => !t.pending && !t.token)).toBe(true);
        unmount();
    });

    it("stops waiting, with no token, when none can be had", async () => {
        vi.spyOn(console, "warn").mockImplementation(() => {});
        const ensure = vi.fn(() => Promise.reject(new Error("403")));
        const { last, unmount } = renderHook(ensure);
        await act(async () => {
            await Promise.resolve();
        });
        expect(last()).toEqual({ pending: false, token: undefined });
        unmount();
        vi.restoreAllMocks();
    });
});
