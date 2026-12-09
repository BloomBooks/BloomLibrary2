import React from "react";

// Returns a component that shows `fallback` while `load` downloads a module's default component in
// a separate js file, then shows that component with the same props. So the code is downloaded to
// the user's browser only if he/she needs it.
//
// Call it at module scope, which the lint rule in eslint.config.mjs enforces. React.lazy makes a
// new component type each time it is called, so a wrapper made during render would make React
// remount its child on every render.
//
// `keyOf` gives the child a key, for a component that sets itself up for one subject when it
// mounts (a book, a report): a new key makes a new one.
export function codeSplit<P extends object>(
    load: () => Promise<{ default: React.ComponentType<P> }>,
    fallback: React.ReactNode = <div />,
    keyOf?: (props: P) => React.Key
): React.FunctionComponent<P> {
    const Lazy = React.lazy(load) as React.ComponentType<any>;
    return (props) => (
        <React.Suspense fallback={fallback}>
            <Lazy key={keyOf?.(props)} {...props} />
        </React.Suspense>
    );
}
