import { useState } from "react";

// The grid's current page, which goes back to the first page whenever `filterKey` changes, so that
// a new search or column filter never asks for a page past the end of its results.
export function useGridPage(
    filterKey: string
): [number, (page: number) => void] {
    // The page belongs to the filter it was chosen with.
    const [chosen, setChosen] = useState({ filterKey, page: 0 });
    const page = chosen.filterKey === filterKey ? chosen.page : 0;
    return [page, (newPage) => setChosen({ filterKey, page: newPage })];
}
