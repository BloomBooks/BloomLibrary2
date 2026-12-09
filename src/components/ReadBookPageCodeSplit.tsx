import React from "react";
import { codeSplit } from "../codeSplit";

export interface IReadBookPageProps {
    id: string;
}

// A new book needs a new ReadBookPage: its state is set up for one book when it mounts.
export const ReadBookPageCodeSplit = codeSplit<IReadBookPageProps>(
    () => import(/* webpackChunkName: "readBookPage" */ "./ReadBookPage"),
    <div>Loading Book...</div>,
    (props) => props.id
);
