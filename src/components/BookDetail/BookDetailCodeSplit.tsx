import React from "react";

export interface IBookDetailProps {
    id: string;
}

const BookDetail = React.lazy(
    () => import(/* webpackChunkName: "bookDetail" */ "./BookDetail")
);

// This is wrapped so that we can keep all the javascript involved in the BookDetail
// in a separate js file, downloaded to the user's browser only if he/she needs it.
export const BookDetailCodeSplit: React.FunctionComponent<IBookDetailProps> = (
    props
) => {
    return (
        <React.Suspense fallback={<div>Loading book information...</div>}>
            {/* A new book (e.g. a Related Books link) needs a new BookDetail: its book query and
            state are set up when it mounts. */}
            <BookDetail key={props.id} {...props} />
        </React.Suspense>
    );
};
