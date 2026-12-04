import React from "react";

const Footer = React.lazy(
    () => import(/* webpackChunkName: "footer" */ "./Footer")
);

// This is wrapped so that we can keep all the javascript involved in the Footer
// in a separate js file, downloaded to the user's browser only if he/she needs it.
export const FooterCodeSplit: React.FunctionComponent = (props) => {
    return (
        <React.Suspense fallback={<div />}>
            <Footer {...props} />
        </React.Suspense>
    );
};
