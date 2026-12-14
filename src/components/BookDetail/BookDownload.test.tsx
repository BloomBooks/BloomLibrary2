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
    ensureDownloadSession: vi.fn(() => Promise.resolve(kToken)),
}));

const kToken = "acct=site&exp=1765717200&sig=abc";

const l10n = createIntl({ locale: "en", messages: {} });
const url =
    "https://api.bloomlibrary.org/v1/fs/harvest/abc/Book.bloompub?download=1";
// The URL the browser follows once the session has given a token.
const urlWithToken = `${url}&${kToken}`;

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

    it("downloads with the session's token added to the URL", async () => {
        const clicked = watchDownloads();
        const ensure = vi.fn(() => Promise.resolve(kToken));
        expect(await downloadBookFile(url, l10n, ensure)).toBe(true);
        expect(ensure).toHaveBeenCalledTimes(1);
        expect(clicked).toEqual([urlWithToken]);
    });

    it("offers a retry when the API rejects the browser, and downloads after it succeeds", async () => {
        const clicked = watchDownloads();
        const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
        const ensure = vi
            .fn<() => Promise<string>>()
            .mockRejectedValueOnce(new DownloadSessionRejectedError())
            .mockResolvedValueOnce(kToken);
        expect(await downloadBookFile(url, l10n, ensure)).toBe(true);
        expect(confirm).toHaveBeenCalledTimes(1);
        expect(ensure).toHaveBeenCalledTimes(2);
        expect(clicked).toEqual([urlWithToken]);
    });

    it("downloads nothing when the user declines to retry", async () => {
        const clicked = watchDownloads();
        vi.spyOn(window, "confirm").mockReturnValue(false);
        const ensure = vi.fn(() =>
            Promise.reject(new DownloadSessionRejectedError())
        );
        expect(await downloadBookFile(url, l10n, ensure)).toBe(false);
        expect(clicked).toEqual([]);
    });

    it("still downloads, without a token, when the session can't be had for another reason", async () => {
        const clicked = watchDownloads();
        const confirm = vi.spyOn(window, "confirm");
        const ensure = vi.fn(() =>
            Promise.reject(new Error("Turnstile script failed to load"))
        );
        expect(await downloadBookFile(url, l10n, ensure)).toBe(true);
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
                new Promise<string>((resolve) => {
                    release = () => resolve(kToken);
                })
        );
        const container = document.createElement("div");
        document.body.appendChild(container);
        const onDownloadStarted = vi.fn();
        act(() => {
            ReactDOM.render(
                <IntlProvider locale="en" messages={{}}>
                    <BookDownloadLink
                        url={url}
                        onDownloadStarted={onDownloadStarted}
                    >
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
        expect(clicked).toEqual([]);
        expect(onDownloadStarted).not.toHaveBeenCalled();
        release();
        await vi.waitFor(() => expect(clicked).toEqual([urlWithToken]));
        await vi.waitFor(() =>
            expect(onDownloadStarted).toHaveBeenCalledTimes(1)
        );
        ReactDOM.unmountComponentAtNode(container);
        container.remove();
    });

    it("doesn't report a download that the user gave up on", async () => {
        const clicked = watchDownloads();
        vi.spyOn(window, "confirm").mockReturnValue(false);
        vi.mocked(ensureDownloadSession).mockImplementationOnce(() =>
            Promise.reject(new DownloadSessionRejectedError())
        );
        const container = document.createElement("div");
        document.body.appendChild(container);
        const onDownloadStarted = vi.fn();
        act(() => {
            ReactDOM.render(
                <IntlProvider locale="en" messages={{}}>
                    <BookDownloadLink
                        url={url}
                        onDownloadStarted={onDownloadStarted}
                    >
                        Download
                    </BookDownloadLink>
                </IntlProvider>,
                container
            );
        });
        act(() => {
            container
                .querySelector("a")!
                .dispatchEvent(
                    new MouseEvent("click", { bubbles: true, cancelable: true })
                );
        });
        await vi.waitFor(() => expect(window.confirm).toHaveBeenCalled());
        await new Promise((resolve) => setTimeout(resolve));
        expect(clicked).toEqual([]);
        expect(onDownloadStarted).not.toHaveBeenCalled();
        ReactDOM.unmountComponentAtNode(container);
        container.remove();
    });
});
