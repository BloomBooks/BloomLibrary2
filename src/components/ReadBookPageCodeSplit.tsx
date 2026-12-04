import React from "react";

export interface IReadBookPageProps {
    id: string;
}

const ReadBookPage = React.lazy(
    () => import(/* webpackChunkName: "readBookPage" */ "./ReadBookPage")
);

// This is wrapped so that we can keep all the javascript involved in the ReadBookPage
// in a separate js file, downloaded to the user's browser only if he/she needs it.
export const ReadBookPageCodeSplit: React.FunctionComponent<IReadBookPageProps> = (
    props
) => {
    return (
        <React.Suspense fallback={<div>Loading Book...</div>}>
            {/* A new book needs a new ReadBookPage: its state is set up for one book when it
            mounts. */}
            <ReadBookPage key={props.id} {...props} />
        </React.Suspense>
    );
};
