import React from "react";
import { codeSplit } from "../../codeSplit";
import { ILanguageGridRowData } from "./LanguageGridColumns";
export interface ILanguageGridControlProps {
    setExportColumnInfo?: (
        columnNamesInDisplayOrder: string[],
        hiddenColumns: string[]
    ) => void;
    setExportData?: (data: ILanguageGridRowData[]) => void;
}

export const LanguageGridControl = codeSplit<ILanguageGridControlProps>(
    () =>
        import(
            /* webpackChunkName: "languageGridControlInternal" */ "./LanguageGridControlInternal"
        ),
    <div>Loading Language Grid...</div>
);
