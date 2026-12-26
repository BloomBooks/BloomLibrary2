import React, { useEffect } from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Each mount of FirebaseUI's widget starts a new sign-in UI on the page's element.
let widgetMounts = 0;
vi.mock("react-firebaseui/StyledFirebaseAuth", () => {
    const FakeStyledFirebaseAuth = () => {
        useEffect(() => {
            widgetMounts++;
        }, []);
        return <div id="widget" />;
    };
    return { default: FakeStyledFirebaseAuth };
});
vi.mock("./firebase", () => ({
    getFirebaseAuth: () => Promise.resolve(),
}));
vi.mock("firebase/compat/app", () => {
    const auth = Object.assign(() => ({}), {
        GoogleAuthProvider: { PROVIDER_ID: "google.com" },
        EmailAuthProvider: { PROVIDER_ID: "password" },
    });
    return { default: { auth } };
});

import { StyledFirebaseAuthCodeSplit } from "./StyledFirebaseAuthCodeSplit";

describe("StyledFirebaseAuthCodeSplit", () => {
    let container: HTMLDivElement;
    beforeEach(() => {
        container = document.createElement("div");
        document.body.appendChild(container);
        widgetMounts = 0;
    });
    afterEach(() => {
        ReactDOM.unmountComponentAtNode(container);
        container.remove();
    });

    async function render() {
        await act(async () => {
            // A new loginComplete each time, as a parent that re-renders passes.
            ReactDOM.render(
                <StyledFirebaseAuthCodeSplit loginComplete={() => {}} />,
                container
            );
            await new Promise((r) => setTimeout(r, 0));
        });
    }

    it("keeps the one FirebaseUI widget when its parent renders again", async () => {
        await render();
        expect(widgetMounts).toBe(1);
        await render();
        expect(widgetMounts).toBe(1);
        expect(container.querySelector("#widget")).not.toBeNull();
    });
});
