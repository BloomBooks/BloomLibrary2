import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { Book } from "../../../model/Book";
import { ArtifactType, getArtifactUrl } from "../ArtifactHelper";
import { getPanelUrl } from "./ArtifactVisibilityPanel";
import { useDownloadToken } from "../BookDownload";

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

    it.each([
        ArtifactType.pdf,
        ArtifactType.epub,
        ArtifactType.bloomReader,
        ArtifactType.bloomSource,
    ])("adds the download token to the %s file's link", (type) => {
        expect(getPanelUrl(book, type, kToken)).toBe(
            `${getArtifactUrl(book, type)}&${kToken}`
        );
    });

    it.each([ArtifactType.readOnline, ArtifactType.shellbook])(
        "leaves the %s link alone",
        (type) => {
            expect(getPanelUrl(book, type, kToken)).toBe(
                getArtifactUrl(book, type)
            );
        }
    );

    it("leaves file links alone until there is a token", () => {
        expect(getPanelUrl(book, ArtifactType.pdf, undefined)).toBe(
            getArtifactUrl(book, ArtifactType.pdf)
        );
    });
    it("gives no link for a file that has no URL, even with a token", () => {
        const noName = makeBook();
        noName.baseUrl = "";
        expect(getPanelUrl(noName, ArtifactType.pdf, kToken)).toBe("");
    });
});

describe("useDownloadToken", () => {
    function renderHook(ensure: () => Promise<string>, enabled = true) {
        const seen: Array<string | undefined> = [];
        const Probe: React.FunctionComponent = () => {
            seen.push(useDownloadToken(enabled, ensure));
            return null;
        };
        const container = document.createElement("div");
        act(() => {
            ReactDOM.render(<Probe />, container);
        });
        return { seen, container };
    }

    it("gets the token as soon as it mounts, before any click", async () => {
        const ensure = vi.fn(() => Promise.resolve(kToken));
        const { seen, container } = renderHook(ensure);
        expect(ensure).toHaveBeenCalledTimes(1);
        await act(async () => {
            await Promise.resolve();
        });
        expect(seen[seen.length - 1]).toBe(kToken);
        ReactDOM.unmountComponentAtNode(container);
    });

    it("asks for no token while disabled (a book with no harvested files)", async () => {
        const ensure = vi.fn(() => Promise.resolve(kToken));
        const { seen, container } = renderHook(ensure, false);
        await act(async () => {
            await Promise.resolve();
        });
        expect(ensure).not.toHaveBeenCalled();
        expect(seen.every((t) => t === undefined)).toBe(true);
        ReactDOM.unmountComponentAtNode(container);
    });

    it("stays undefined when no token can be had", async () => {
        vi.spyOn(console, "warn").mockImplementation(() => {});
        const ensure = vi.fn(() => Promise.reject(new Error("403")));
        const { seen, container } = renderHook(ensure);
        await act(async () => {
            await Promise.resolve();
        });
        expect(seen.every((t) => t === undefined)).toBe(true);
        ReactDOM.unmountComponentAtNode(container);
        vi.restoreAllMocks();
    });
});
