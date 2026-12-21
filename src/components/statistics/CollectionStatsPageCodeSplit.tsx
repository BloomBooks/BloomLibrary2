import React from "react";

export interface ICollectionStatsPageProps {
    collectionName: string;
    filters: string[];
    screen?: string;
}

// Made once, at module scope. A React.lazy made inside the component would be a new component type
// on every render, so each change of the address (screen, date range, grouping) would unmount the
// whole stats page and mount it again, losing its state and sending its stats requests again.
const CollectionStatsPage = React.lazy(
    () =>
        import(
            /* webpackChunkName: "collectionStatsPage" */ "./CollectionStatsPage"
        )
);

// This is wrapped so that we can keep all the javascript involved in the CollectionStatsPage
// in a separate js file, downloaded to the user's browser only if he/she needs it.
export const CollectionStatsPageCodeSplit: React.FunctionComponent<ICollectionStatsPageProps> = (
    props
) => {
    return (
        <React.Suspense fallback={<div>Loading stats...</div>}>
            <CollectionStatsPage {...props} />
        </React.Suspense>
    );
};
