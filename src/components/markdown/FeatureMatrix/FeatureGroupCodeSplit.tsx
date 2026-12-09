import React from "react";
import { codeSplit } from "../../../codeSplit";

export interface IFeatureGroupProps {
    name: string;
}

export const FeatureGroupCodeSplit = codeSplit<IFeatureGroupProps>(
    () => import(/* webpackChunkName: "featureGroup" */ "./FeatureGroup")
);
