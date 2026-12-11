import React, { useEffect } from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { codeSplit } from "./codeSplit";

let mounts = 0;
const Loaded = (props: { label: string }) => {
    useEffect(() => {
        mounts++;
    }, []);
    return <div>{props.label}</div>;
};

let finishLoading: () => void;
const Split = codeSplit<{ label: string }>(
    () =>
        new Promise((resolve) => {
            finishLoading = () => resolve({ default: Loaded });
        }),
    <div>loading</div>
);

let container: HTMLDivElement;
beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    mounts = 0;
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

describe("codeSplit", () => {
    it("shows the fallback until the module loads, then the component with its props", async () => {
        await render(<Split label="first" />);
        expect(container.textContent).toBe("loading");

        await act(async () => {
            finishLoading();
            await new Promise((r) => setTimeout(r, 0));
        });
        expect(container.textContent).toBe("first");

        // A re-render with new props updates the same component.
        await render(<Split label="second" />);
        expect(container.textContent).toBe("second");
        expect(mounts).toBe(1);
    });
});
