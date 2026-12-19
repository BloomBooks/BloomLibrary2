import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { IntlProvider } from "react-intl";
import { ArtifactVisibilitySettings } from "../../../model/ArtifactVisibilitySettings";
import { ArtifactType } from "../ArtifactHelper";
import { ArtifactAndChoice } from "./ArtifactAndChoice";

function renderLink(url: string | undefined): HTMLAnchorElement {
    const container = document.createElement("div");
    act(() => {
        ReactDOM.render(
            <IntlProvider locale="en" messages={{}} onError={() => {}}>
                <ArtifactAndChoice
                    type={ArtifactType.pdf}
                    visibilitySettings={new ArtifactVisibilitySettings()}
                    url={url}
                    onChange={() => {}}
                    currentUserIsUploader={true}
                />
            </IntlProvider>,
            container
        );
    });
    return container.querySelector("a")!;
}

describe("ArtifactAndChoice's link", () => {
    it("opens a file in a new tab", () => {
        const link = renderLink("https://api.bloomlibrary.org/v1/fs/x.pdf");
        expect(link.getAttribute("href")).toBe(
            "https://api.bloomlibrary.org/v1/fs/x.pdf"
        );
        expect(link.getAttribute("target")).toBe("_blank");
        expect(link.getAttribute("aria-disabled")).toBe("false");
    });

    // An empty href would reload the book's page; no href makes the click do nothing.
    it.each([
        ["while its token is on its way", undefined],
        ["when there is no file", ""],
    ])("can't be followed %s", (_, url) => {
        const link = renderLink(url);
        expect(link.hasAttribute("href")).toBe(false);
        expect(link.hasAttribute("target")).toBe(false);
        expect(link.getAttribute("aria-disabled")).toBe("true");
    });
});
