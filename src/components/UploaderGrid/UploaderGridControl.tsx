import React from "react";
import { codeSplit } from "../../codeSplit";
import { IUploaderGridData } from "./UploaderGridColumns";
export interface IUploaderGridControlProps {
    setExportColumnInfo?: (
        columnNamesInDisplayOrder: string[],
        hiddenColumns: string[]
    ) => void;
    setExportData?: (data: IUploaderGridData[]) => void;
}

export const UploaderGridControl = codeSplit<IUploaderGridControlProps>(
    () =>
        import(
            /* webpackChunkName: "uploaderGridControlInternal" */ "./UploaderGridControlInternal"
        ),
    <div>Loading Uploader Grid...</div>
);
