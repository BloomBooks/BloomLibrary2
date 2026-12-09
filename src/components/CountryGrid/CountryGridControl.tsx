import React from "react";
import { codeSplit } from "../../codeSplit";
import { ICountryGridRowData } from "./CountryGridColumns";
export interface ICountryGridControlProps {
    setExportColumnInfo?: (
        columnNamesInDisplayOrder: string[],
        hiddenColumns: string[]
    ) => void;
    setExportData?: (data: ICountryGridRowData[]) => void;
}

export const CountryGridControl = codeSplit<ICountryGridControlProps>(
    () =>
        import(
            /* webpackChunkName: "countryGridControlInternal" */ "./CountryGridControlInternal"
        ),
    <div>Loading Country Grid...</div>
);
