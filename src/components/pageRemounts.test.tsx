import React, { useEffect } from "react";
import ReactDOM from "react-dom";
import { act, Simulate } from "react-dom/test-utils";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Each fake counts its mounts, so a test can tell a re-render from a fresh component.
const { mounts, fakeComponent } = vi.hoisted(() => {
    const mounts: Record<string, number> = {};
    function fakeComponent(name: string) {
        const Fake = () => {
            useEffect(() => {
                mounts[name] = (mounts[name] ?? 0) + 1;
            }, []);
            return <div>{name}</div>;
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

// For BulkEditPage: a fake grid, and a fake publisher panel (the one shown first) whose button
// stands in for a finished bulk change.
vi.mock("./Grid/GridControl", () => ({
    GridControl: fakeComponent("GridControl"),
}));
vi.mock("./BulkEdit/AssignPublisherPanel", () => ({
    AssignPublisherPanel: (props: { refresh: () => void }) => (
        <button id="refresh" onClick={props.refresh}></button>
    ),
}));
// For GridPage.
vi.mock("./Breadcrumbs", () => ({ Breadcrumbs: () => null }));
vi.mock("./Grid/GridExport", () => ({
    setGridExportFilter: () => {},
    setGridExportColumnInfo: () => {},
    getAllGridDataAndExportCsv: () => {},
}));
vi.mock("react-intl", async (importOriginal) => ({
    ...(await importOriginal<typeof import("react-intl")>()),
    useIntl: () => ({
        formatMessage: (m: { defaultMessage: string }) => m.defaultMessage,
    }),
}));
vi.mock("../connection/LoggedInUser", () => ({
    useGetLoggedInUser: () => ({ email: "moderator@example.com" }),
}));

// For Routes: render each route's page with no theme or embedding around it.
vi.mock("./pages/ThemeForLocation", async (importOriginal) => ({
    ...(await importOriginal<typeof import("./pages/ThemeForLocation")>()),
    ThemeForLocation: (props: { children: React.ReactNode }) => (
        <>{props.children}</>
    ),
}));
vi.mock("./Embedding/EmbeddingHost", async (importOriginal) => ({
    ...(await importOriginal<typeof import("./Embedding/EmbeddingHost")>()),
    useSetEmbeddedUrl: () => {},
}));

import { MemoryRouter, useHistory } from "react-router-dom";
import { Routes } from "./Routes";
import BulkEditPage from "./BulkEdit/BulkEditPage";
import { GridPage } from "./Grid/GridPage";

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

// The whole app's routes, opened at url, and a function that goes to another url.
function routesAt(url: string) {
    let history: ReturnType<typeof useHistory> | undefined;
    const KeepHistory = () => {
        history = useHistory();
        return null;
    };
    const app = (
        <MemoryRouter initialEntries={[url]}>
            <KeepHistory />
            <Routes />
        </MemoryRouter>
    );
    const goTo = (to: string) =>
        act(async () => {
            history!.push(to);
            await new Promise((r) => setTimeout(r, 0));
        });
    return { app, goTo };
}

describe("Routes makes a new page only for a new book or collection", () => {
    it.each([
        { name: "BookDetail", url: (id: string) => `/book/${id}` },
        { name: "ReadBookPage", url: (id: string) => `/player/${id}` },
        {
            name: "CollectionStatsPage",
            url: (collection: string) => `/${collection}/stats`,
        },
    ])("$name", async ({ name, url }) => {
        const { app, goTo } = routesAt(url("a"));
        await render(app);
        await render(app);
        expect(mounts[name]).toBe(1);
        await goTo(url("b"));
        expect(mounts[name]).toBe(2);
    });

    it("keeps the statistics page for another screen of the same collection", async () => {
        const { app, goTo } = routesAt("/topic:Health/stats");
        await render(app);
        await goTo("/topic:Health/stats/bookStatistics");
        expect(mounts["CollectionStatsPage"]).toBe(1);
    });
});

// The grid pages read the location to set the browser tab's title, so they need a router.
const inRouter = (page: React.ReactElement) => (
    <MemoryRouter>{page}</MemoryRouter>
);

// A new search needs a new grid: the grid keeps its page, column filters and open editors while
// it stays mounted.
describe.each([
    {
        name: "GridPage",
        make: (filters: string) => inRouter(<GridPage filters={filters} />),
    },
    {
        name: "BulkEditPage",
        make: (filters: string) => inRouter(<BulkEditPage filters={filters} />),
    },
])("$name", ({ make }) => {
    it("makes a new grid for a new search, and keeps it otherwise", async () => {
        await render(make(":search:frog"));
        await render(make(":search:frog"));
        expect(mounts["GridControl"]).toBe(1);
        await render(make(":search:dog"));
        expect(mounts["GridControl"]).toBe(2);
    });
});

describe("BulkEditPage", () => {
    it("keeps the chosen operation for a new search", async () => {
        const { app, goTo } = routesAt("/bulk/:search:frog");
        await render(app);
        const operation = () =>
            container.querySelector<HTMLSelectElement>("select")!;
        await act(async () => {
            operation().value = "1";
            Simulate.change(operation());
        });
        expect(operation().value).toBe("1");
        await goTo("/bulk/:search:dog");
        expect(operation().value).toBe("1");
    });

    it("makes a new grid after a bulk change, so the grid queries the books again", async () => {
        await render(inRouter(<BulkEditPage filters="" />));
        expect(mounts["GridControl"]).toBe(1);
        await act(async () => {
            container.querySelector<HTMLButtonElement>("#refresh")!.click();
        });
        expect(mounts["GridControl"]).toBe(2);
    });
});
