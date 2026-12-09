import { useState } from "react";

// The grid's current page, which goes back to the first page whenever `filterKey` changes, so that
// a new search or column filter never asks for a page past the end of its results.
export function useGridPage(
    filterKey: string
): [number, (page: number) => void] {
    const [page, setPage] = useState(0);
    const [pageFilterKey, setPageFilterKey] = useState(filterKey);
    if (pageFilterKey !== filterKey) {
        // Set during render, so the grid never queries the old page with the new filter.
        setPageFilterKey(filterKey);
        setPage(0);
        return [0, setPage];
    }
    return [page, setPage];
}
