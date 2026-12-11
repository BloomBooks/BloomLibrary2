import { useState } from "react";

// The grid's current page, which goes back to the first page whenever `filterKey` changes, however
// it changed (a column filter, Clear Filters, or Back restoring another entry's filters), so the grid
// never shows a later page of results the user has not paged through.
export function useGridPage(
    filterKey: string
): [number, (page: number) => void] {
    // The page belongs to the filter it was chosen with.
    const [chosen, setChosen] = useState({ filterKey, page: 0 });
    const setPage = (page: number) => setChosen({ filterKey, page });
    if (chosen.filterKey !== filterKey) {
        // Set during render, so the grid never queries the old page with the new filter.
        setChosen({ filterKey, page: 0 });
        return [0, setPage];
    }
    return [chosen.page, setPage];
}
