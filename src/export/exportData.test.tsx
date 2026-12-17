import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { ExportDataFn, useProvideDataForExport } from "./exportData";

// A screen that offers `rows` for export, as the stats screens do.
const Screen: React.FunctionComponent<{
    rows: object[] | undefined;
    registerExportDataFn: (fn: ExportDataFn | undefined) => void;
}> = (props) => {
    // As in the stats screens, the rows are not among the props that the hook watches.
    useProvideDataForExport(props.rows, {
        registerExportDataFn: props.registerExportDataFn,
    });
    return null;
};

describe("useProvideDataForExport", () => {
    let container: HTMLDivElement;
    let exportDataFn: ExportDataFn | undefined;
    const register = (fn: ExportDataFn | undefined) => {
        exportDataFn = fn;
    };
    const show = (rows: object[] | undefined) =>
        act(() => {
            ReactDOM.render(
                <Screen rows={rows} registerExportDataFn={register} />,
                container
            );
        });

    beforeEach(() => {
        container = document.createElement("div");
        exportDataFn = undefined;
    });
    afterEach(() => {
        ReactDOM.unmountComponentAtNode(container);
    });

    it("exports the rows as they are now, when a row changed after the screen first offered them", () => {
        // The Book Statistics screen offers its rows when the stats arrive, then fills in a
        // book's language when the Parse query answers.
        show([{ title: "Cat", language: "" }]);
        show([{ title: "Cat", language: "en" }]);

        expect(exportDataFn?.()).toEqual([
            ["title", "language"],
            ["Cat", "en"],
        ]);
    });

    it("gives a column to a value that only a later row has", () => {
        // Only a book whose language has a name gets a languageName.
        show([
            { title: "Cat", language: "" },
            { title: "Dog", language: "en", languageName: "English" },
        ]);

        expect(exportDataFn?.()).toEqual([
            ["title", "language", "languageName"],
            ["Cat", "", ""],
            ["Dog", "en", "English"],
        ]);
    });

    it("offers no export while there are no rows", () => {
        show(undefined);
        expect(exportDataFn).toBeUndefined();

        show([]);
        expect(exportDataFn).toBeUndefined();
    });
});
