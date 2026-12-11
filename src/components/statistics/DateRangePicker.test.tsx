import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { IntlProvider } from "react-intl";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { DateRangePicker, IDateRange } from "./DateRangePicker";

let container: HTMLDivElement;
beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
});
afterEach(() => {
    ReactDOM.unmountComponentAtNode(container);
    container.remove();
});

function openPicker(setRange: (range: IDateRange) => void) {
    act(() => {
        ReactDOM.render(
            <IntlProvider locale="en" onError={() => {}}>
                <DateRangePicker
                    range={{ startDate: undefined, endDate: undefined }}
                    setRange={setRange}
                />
            </IntlProvider>,
            container
        );
    });
    act(() => {
        container.querySelector("button")!.click();
    });
    return container.querySelectorAll(".react-calendar");
}

describe("DateRangePicker", () => {
    it.each([
        ["start", 0],
        ["end", 1],
    ] as const)("closes once the %s date is picked", (_name, calendarIndex) => {
        const setRange = vi.fn();
        const calendars = openPicker(setRange);
        expect(calendars).toHaveLength(2);

        const day = [
            ...calendars[calendarIndex].querySelectorAll<HTMLButtonElement>(
                ".react-calendar__month-view__days__day:not(.react-calendar__month-view__days__day--neighboringMonth)"
            ),
        ].find((tile) => tile.textContent === "10")!;
        act(() => {
            day.click();
        });

        expect(setRange).toHaveBeenCalledTimes(1);
        expect(container.querySelector(".react-calendar")).toBeNull();
    });
});
