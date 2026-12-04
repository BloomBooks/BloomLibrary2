import React from "react";

export interface IFeatureGroupProps {
    name: string;
}

const FeatureGroup = React.lazy(
    () => import(/* webpackChunkName: "featureGroup" */ "./FeatureGroup")
);

// This is wrapped so that we can keep all the javascript involved in the FeatureGroup
// in a separate js file, downloaded to the user's browser only if he/she needs it.
export const FeatureGroupCodeSplit: React.FunctionComponent<IFeatureGroupProps> = (
    props
) => {
    return (
        <React.Suspense fallback={<div />}>
            <FeatureGroup {...props} />
        </React.Suspense>
    );
};
