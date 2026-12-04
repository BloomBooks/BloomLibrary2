import React from "react";

export interface ICollectionStatsPageProps {
    collectionName: string;
    filters: string[];
    screen?: string;
}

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
