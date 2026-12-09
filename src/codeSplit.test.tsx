import React, { useEffect } from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { codeSplit } from "./codeSplit";

let mounts = 0;
const Loaded = (props: { id: string; label: string }) => {
    useEffect(() => {
        mounts++;
    }, []);
    return (
        <div>
            {props.id}:{props.label}
        </div>
    );
};

let finishLoading: () => void;
const Split = codeSplit<{ id: string; label: string }>(
    () =>
        new Promise((resolve) => {
            finishLoading = () => resolve({ default: Loaded });
        }),
    <div>loading</div>,
    (props) => props.id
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
        await render(<Split id="a" label="first" />);
        expect(container.textContent).toBe("loading");

        await act(async () => {
            finishLoading();
            await new Promise((r) => setTimeout(r, 0));
        });
        expect(container.textContent).toBe("a:first");

        // A re-render with new props updates the same component; a new key makes a new one.
        await render(<Split id="a" label="second" />);
        expect(container.textContent).toBe("a:second");
        expect(mounts).toBe(1);
        await render(<Split id="b" label="second" />);
        expect(mounts).toBe(2);
    });
});
