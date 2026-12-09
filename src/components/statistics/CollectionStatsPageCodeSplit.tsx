import React from "react";
import { codeSplit } from "../../codeSplit";

export interface ICollectionStatsPageProps {
    collectionName: string;
    filters: string[];
    screen?: string;
}

// CollectionStatsPage reads the report to show from the URL only when it mounts, so a new URL
// (Back, Forward, a link) needs a new one.
export const CollectionStatsPageCodeSplit = codeSplit<ICollectionStatsPageProps>(
    () =>
        import(
            /* webpackChunkName: "collectionStatsPage" */ "./CollectionStatsPage"
        ),
    <div>Loading stats...</div>,
    (props) => [props.collectionName, ...props.filters, props.screen].join("/")
);
