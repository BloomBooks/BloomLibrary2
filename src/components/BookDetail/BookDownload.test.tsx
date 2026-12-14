import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { createIntl, IntlProvider } from "react-intl";
import { BookDownloadLink, downloadBookFile } from "./BookDownload";
import {
    DownloadSessionRejectedError,
    ensureDownloadSession,
} from "../../connection/DownloadSession";

// BookDownloadLink uses the real session helper; stand in for it so no Turnstile script loads.
vi.mock("../../connection/DownloadSession", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../../connection/DownloadSession")
    >()),
    ensureDownloadSession: vi.fn(() => Promise.resolve()),
}));

const l10n = createIntl({ locale: "en", messages: {} });
const url =
    "https://api.bloomlibrary.org/v1/fs/harvest/abc/Book.bloompub?download=1";

// Records the links that downloadBookFile clicks, instead of letting jsdom follow them.
function watchDownloads(): string[] {
    const clicked: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
        this: HTMLAnchorElement
    ) {
        clicked.push(this.href);
    });
    return clicked;
}

describe("downloadBookFile", () => {
    beforeEach(() => {
        vi.spyOn(console, "warn").mockImplementation(() => {});
    });
    afterEach(() => vi.restoreAllMocks());

    it("downloads once the session is in place", async () => {
        const clicked = watchDownloads();
        const ensure = vi.fn(() => Promise.resolve());
        await downloadBookFile(url, l10n, ensure);
        expect(ensure).toHaveBeenCalledTimes(1);
        expect(clicked).toEqual([url]);
    });

    it("offers a retry when the API rejects the browser, and downloads after it succeeds", async () => {
        const clicked = watchDownloads();
        const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
        const ensure = vi
            .fn<() => Promise<void>>()
            .mockRejectedValueOnce(new DownloadSessionRejectedError())
            .mockResolvedValueOnce(undefined);
        await downloadBookFile(url, l10n, ensure);
        expect(confirm).toHaveBeenCalledTimes(1);
        expect(ensure).toHaveBeenCalledTimes(2);
        expect(clicked).toEqual([url]);
    });

    it("downloads nothing when the user declines to retry", async () => {
        const clicked = watchDownloads();
        vi.spyOn(window, "confirm").mockReturnValue(false);
        const ensure = vi.fn(() =>
            Promise.reject(new DownloadSessionRejectedError())
        );
        await downloadBookFile(url, l10n, ensure);
        expect(clicked).toEqual([]);
    });

    it("still downloads when the session can't be had for another reason", async () => {
        const clicked = watchDownloads();
        const confirm = vi.spyOn(window, "confirm");
        const ensure = vi.fn(() =>
            Promise.reject(new Error("Turnstile script failed to load"))
        );
        await downloadBookFile(url, l10n, ensure);
        expect(confirm).not.toHaveBeenCalled();
        expect(clicked).toEqual([url]);
    });
});

describe("BookDownloadLink", () => {
    afterEach(() => vi.restoreAllMocks());

    it("gets the session before downloading, instead of following the link at once", async () => {
        const clicked = watchDownloads();
        let release: () => void = () => {};
        vi.mocked(ensureDownloadSession).mockImplementationOnce(
            () =>
                new Promise<void>((resolve) => {
                    release = resolve;
                })
        );
        const container = document.createElement("div");
        document.body.appendChild(container);
        const onClick = vi.fn();
        act(() => {
            ReactDOM.render(
                <IntlProvider locale="en" messages={{}}>
                    <BookDownloadLink url={url} onClick={onClick}>
                        Download
                    </BookDownloadLink>
                </IntlProvider>,
                container
            );
        });
        const link = container.querySelector("a")!;
        expect(link.getAttribute("href")).toBe(url);
        const event = new MouseEvent("click", {
            bubbles: true,
            cancelable: true,
        });
        act(() => {
            link.dispatchEvent(event);
        });
        expect(event.defaultPrevented).toBe(true);
        expect(onClick).toHaveBeenCalledTimes(1);
        expect(clicked).toEqual([]);
        release();
        await vi.waitFor(() => expect(clicked).toEqual([url]));
        ReactDOM.unmountComponentAtNode(container);
        container.remove();
    });
});
