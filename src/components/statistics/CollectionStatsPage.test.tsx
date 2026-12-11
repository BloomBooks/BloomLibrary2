import React, { useEffect } from "react";
import ReactDOM from "react-dom";
import { act, Simulate } from "react-dom/test-utils";
import { IntlProvider } from "react-intl";
import { MemoryRouter, Route, useHistory } from "react-router-dom";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Each fake screen shows its name, and the page counts its own mounts.
const { mounts, fakeScreen } = vi.hoisted(() => {
    const mounts = { page: 0 };
    const fakeScreen = (name: string) => () => (
        <div id="screen-name">{name}</div>
    );
    return { mounts, fakeScreen };
});
vi.mock("./StatsOverviewScreen", () => ({
    StatsOverviewScreen: fakeScreen("overview"),
}));
vi.mock("./BookStatsReport", () => ({
    BookStatsReport: fakeScreen("bookStatistics"),
}));
vi.mock("./ComprehensionQuestionsReport", () => ({
    ComprehensionQuestionsReport: fakeScreen("comprehensionQuestions"),
}));
vi.mock("./ReaderSessionsChart", () => ({
    ReaderSessionsChart: fakeScreen("bloomReaderSessions"),
}));
vi.mock("./StatsLocationScreen", () => ({
    StatsLocationScreen: fakeScreen("locations"),
}));
vi.mock("./StatsCredits", () => ({ StatsCredits: () => null }));
vi.mock("dom-to-image-more", () => ({ default: {} }));
vi.mock("svgsaver", () => ({ default: class {} }));
vi.mock("../../model/Collections", () => ({
    useGetCollection: () => ({
        collection: { urlKey: "topic:Health", label: "Health" },
        loading: false,
    }),
}));
vi.mock("../../localization/CollectionLabel", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../../localization/CollectionLabel")
    >()),
    useGetLocalizedCollectionLabel: () => "Health",
}));
vi.mock("../Routes", () => ({ useSetBrowserTabTitle: () => {} }));
vi.mock("./useDateRangeQueryParam", () => ({
    useDateRangeQueryParam: () => [
        { startDate: undefined, endDate: undefined },
        () => {},
    ],
}));

import { CollectionStatsPage } from "./CollectionStatsPage";

let container: HTMLDivElement;
let history: ReturnType<typeof useHistory>;
beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    mounts.page = 0;
});
afterEach(() => {
    ReactDOM.unmountComponentAtNode(container);
    container.remove();
});

const CountedPage = (props: { screen?: string }) => {
    useEffect(() => {
        mounts.page++;
    }, []);
    history = useHistory();
    return (
        <CollectionStatsPage
            collectionName="topic:Health"
            filters={[]}
            screen={props.screen}
        />
    );
};

async function renderAt(url: string) {
    await act(async () => {
        ReactDOM.render(
            <IntlProvider locale="en" onError={() => {}}>
                <MemoryRouter initialEntries={[url]}>
                    <Route
                        path="/topic:Health/stats/:screen?"
                        render={({ match }) => (
                            <CountedPage screen={match.params.screen} />
                        )}
                    />
                </MemoryRouter>
            </IntlProvider>,
            container
        );
    });
}

const shownScreen = () => container.querySelector("#screen-name")?.textContent;
const screenSelect = () => container.querySelector("select")!;

describe("CollectionStatsPage", () => {
    it("shows the screen the URL names", async () => {
        await renderAt("/topic:Health/stats/bookStatistics");
        expect(shownScreen()).toBe("bookStatistics");
    });

    it("shows the overview for a screen it doesn't have", async () => {
        await renderAt("/topic:Health/stats/nonsense");
        expect(shownScreen()).toBe("overview");
    });

    it("puts a picked screen in the URL, and Back shows the screen before it", async () => {
        await renderAt("/topic:Health/stats");
        expect(shownScreen()).toBe("overview");

        const bookStatistics = [...screenSelect().options].find(
            (o) => o.textContent === "Book Statistics"
        )!;
        await act(async () => {
            screenSelect().value = bookStatistics.value;
            Simulate.change(screenSelect());
        });
        expect(history.location.pathname).toBe(
            "/topic:Health/stats/bookStatistics"
        );
        expect(shownScreen()).toBe("bookStatistics");

        await act(async () => {
            history.goBack();
        });
        expect(history.location.pathname).toBe("/topic:Health/stats");
        expect(shownScreen()).toBe("overview");
        expect(mounts.page).toBe(1);
    });
});
