import React from "react";
import { codeSplit } from "../../codeSplit";

export interface IBulkEditPageProps {
    filters: string;
}

export const BulkEditPageCodeSplit = codeSplit<IBulkEditPageProps>(
    () => import(/* webpackChunkName: "bulkEditPage" */ "./BulkEditPage"),
    <div>Loading Bulk Edit...</div>
);
