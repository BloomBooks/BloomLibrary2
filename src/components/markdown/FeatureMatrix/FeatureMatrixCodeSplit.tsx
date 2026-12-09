import React from "react";
import { codeSplit } from "../../../codeSplit";

export interface IFeatureMatrixProps {
    // These are passed in as props so they can be localized in Contentful.
    freeLabel?: string;
    proLabel?: string;
    communityLabel?: string;
    enterpriseLabel?: string;
}

export const FeatureMatrixCodeSplit = codeSplit<IFeatureMatrixProps>(
    () => import(/* webpackChunkName: "featureMatrix" */ "./FeatureMatrix")
);
