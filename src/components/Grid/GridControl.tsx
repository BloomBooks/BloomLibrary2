import React from "react";
import { codeSplit } from "../../codeSplit";
import { IFilter } from "../../IFilter";
import { Filter as GridFilter } from "@devexpress/dx-react-grid";
export interface IGridControlProps {
    showFilterSpec?: boolean;
    setCurrentFilter?: (
        completeFilter: IFilter, //includes the search box
        gridColumnFilters: GridFilter[] //just the filters from the headers of the columns
    ) => void;
    initialGridFilters?: GridFilter[];
    contextFilter?: IFilter;
    setExportData?: (
        columnNamesInDisplayOrder: string[],
        hiddenColumns: string[],
        sortingArray: Array<{ columnName: string; descending: boolean }>
    ) => void;
}

export const GridControl = codeSplit<IGridControlProps>(
    () =>
        import(
            /* webpackChunkName: "gridControlInternal" */ "./GridControlInternal"
        ),
    <div>Loading Grid...</div>
);
