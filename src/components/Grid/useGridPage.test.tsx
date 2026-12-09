import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { useGridPage } from "./useGridPage";

// Every page the grid would query, in the order it renders them.
let pagesRendered: number[];
let setPage: (page: number) => void;
const Grid = (props: { filter: string }) => {
    const [page, set] = useGridPage(props.filter);
    pagesRendered.push(page);
    setPage = set;
    return null;
};

let container: HTMLDivElement;
beforeEach(() => {
    container = document.createElement("div");
    pagesRendered = [];
});
afterEach(() => ReactDOM.unmountComponentAtNode(container));

const render = (filter: string) =>
    act(() => {
        ReactDOM.render(<Grid filter={filter} />, container);
    });

describe("useGridPage", () => {
    it("keeps the page across re-renders with the same filter", () => {
        render('{"search":"frog"}');
        act(() => setPage(4));
        render('{"search":"frog"}');
        expect(pagesRendered[pagesRendered.length - 1]).toBe(4);
    });

    it("goes back to the first page for a new filter, without rendering the old page with it", () => {
        render('{"search":"frog"}');
        act(() => setPage(4));
        pagesRendered = [];
        render('{"search":"dog"}');
        expect(pagesRendered).not.toContain(4);
        expect(pagesRendered[pagesRendered.length - 1]).toBe(0);

        // and the user can page through the new results
        act(() => setPage(2));
        expect(pagesRendered[pagesRendered.length - 1]).toBe(2);
    });
});
