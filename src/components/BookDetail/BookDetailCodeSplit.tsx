import React from "react";
import { codeSplit } from "../../codeSplit";

export interface IBookDetailProps {
    id: string;
}

// A new book (e.g. a Related Books link) needs a new BookDetail: its book query and state are set
// up when it mounts.
export const BookDetailCodeSplit = codeSplit<IBookDetailProps>(
    () => import(/* webpackChunkName: "bookDetail" */ "./BookDetail"),
    <div>Loading book information...</div>,
    (props) => props.id
);
