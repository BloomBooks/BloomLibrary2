import React, { useEffect } from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Each fake counts its mounts, so a test can tell a re-render from a fresh component.
const { mounts, fakeComponent } = vi.hoisted(() => {
    const mounts: Record<string, number> = {};
    function fakeComponent(name: string) {
        const Fake = (props: any) => {
            useEffect(() => {
                mounts[name] = (mounts[name] ?? 0) + 1;
            }, []);
            return (
                <div>
                    {name}
                    {props.refresh && (
                        <button id="refresh" onClick={props.refresh}></button>
                    )}
                </div>
            );
        };
        return Fake;
    }
    return { mounts, fakeComponent };
});

vi.mock("./BookDetail/BookDetail", () => ({
    default: fakeComponent("BookDetail"),
}));
vi.mock("./ReadBookPage", () => ({ default: fakeComponent("ReadBookPage") }));
vi.mock("./statistics/CollectionStatsPage", () => ({
    default: fakeComponent("CollectionStatsPage"),
}));

// For BulkEditPage: a fake grid, a publisher panel whose button stands in for a finished bulk
// change, and nothing else.
vi.mock("./Grid/GridControl", () => ({
    GridControl: fakeComponent("GridControl"),
}));
vi.mock("./BulkEdit/AssignPublisherPanel", () => ({
    AssignPublisherPanel: fakeComponent("AssignPublisherPanel"),
}));
vi.mock("./BulkEdit/AddTagPanel", () => ({ AddTagPanel: () => null }));
vi.mock("./BulkEdit/AssignOriginalPublisherPanel", () => ({
    AssignOriginalPublisherPanel: () => null,
}));
vi.mock("./BulkEdit/RequestHarvestPanel", () => ({
    RequestHarvestPanel: () => null,
}));
vi.mock("./BulkEdit/HideBooksPanel", () => ({ HideBooksPanel: () => null }));
vi.mock("./BulkEdit/AddFeaturePanel", () => ({ AddFeaturePanel: () => null }));
vi.mock("./BulkEdit/RebrandPanel", () => ({ RebrandPanel: () => null }));
vi.mock("./BulkEdit/AssignNotesPanel", () => ({
    AssignNotesPanel: () => null,
}));
vi.mock("./Routes", () => ({ useSetBrowserTabTitle: () => {} }));
vi.mock("../connection/LoggedInUser", () => ({
    useGetLoggedInUser: () => ({ email: "moderator@example.com" }),
}));

import { BookDetailCodeSplit } from "./BookDetail/BookDetailCodeSplit";
import { ReadBookPageCodeSplit } from "./ReadBookPageCodeSplit";
import { CollectionStatsPageCodeSplit } from "./statistics/CollectionStatsPageCodeSplit";
import BulkEditPage from "./BulkEdit/BulkEditPage";

let container: HTMLDivElement;
beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    for (const k of Object.keys(mounts)) delete mounts[k];
});
afterEach(() => {
    ReactDOM.unmountComponentAtNode(container);
    container.remove();
});

async function render(element: React.ReactElement) {
    await act(async () => {
        ReactDOM.render(element, container);
        await new Promise((r) => setTimeout(r, 0));
    });
}

describe("lazy wrappers make a new child only for a new book or report", () => {
    it.each([
        {
            name: "BookDetail",
            make: (id: string) => <BookDetailCodeSplit id={id} />,
        },
        {
            name: "ReadBookPage",
            make: (id: string) => <ReadBookPageCodeSplit id={id} />,
        },
        {
            name: "CollectionStatsPage",
            make: (screen: string) => (
                <CollectionStatsPageCodeSplit
                    collectionName="topic:Health"
                    filters={[]}
                    screen={screen}
                />
            ),
        },
    ])("$name", async ({ name, make }) => {
        await render(make("a"));
        await render(make("a"));
        expect(mounts[name]).toBe(1);
        await render(make("b"));
        expect(mounts[name]).toBe(2);
    });
});

describe("BulkEditPage", () => {
    it("makes a new grid after a bulk change, so the grid queries the books again", async () => {
        await render(<BulkEditPage filters="" />);
        expect(mounts["GridControl"]).toBe(1);
        await act(async () => {
            container.querySelector<HTMLButtonElement>("#refresh")!.click();
        });
        expect(mounts["GridControl"]).toBe(2);
    });
});
