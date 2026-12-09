import React from "react";
import { codeSplit } from "../../codeSplit";

export interface ICollectionReportProps {
    collectionName: string;
}

export const CollectionReportSplit = codeSplit<ICollectionReportProps>(
    () =>
        import(/* webpackChunkName: "CollectionReport" */ "./CollectionReport"),
    <div>Loading report...</div>
);
