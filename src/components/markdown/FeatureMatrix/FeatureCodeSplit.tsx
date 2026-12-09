import React from "react";
import { codeSplit } from "../../../codeSplit";

export interface IFeatureProps {
    name: string;
    freeText?: string;
    proText?: string;
    communityText?: string;
    enterpriseText?: string;
    pro: boolean;
    community: boolean;
    enterprise: boolean;
}

export const FeatureCodeSplit = codeSplit<IFeatureProps>(
    () => import(/* webpackChunkName: "feature" */ "./Feature")
);
