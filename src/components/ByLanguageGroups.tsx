import React, { useContext, useEffect, useState, useMemo } from "react";
import { IFilter } from "../IFilter";
import { CachedTablesContext } from "../model/CacheProvider";
import {
    getDisplayNamesForLanguage,
    ILanguage,
    kTagForNoLanguage,
} from "../model/Language";
import {
    useSearchBooks,
    IBasicBookInfo,
} from "../connection/LibraryQueryHooks";
import { BookGroup } from "./BookGroup";
import {
    bookHasFeatureInLanguage,
    featureIsLanguageDependent,
} from "./FeatureHelper";
import { BookOrderingScheme, ICollection } from "../model/ContentInterfaces";
import { doExpensiveClientSideSortingIfNeeded } from "../connection/sorting";
import { DefaultBookComparisonKeyIgnoringLanguages } from "../model/DuplicateBookFilter";

/* ----------------------------------------------------------------------------------------------------------------
*   Future Enhancement
*   Currently this is what we do
*   1) query all books
*   2) make a group for each language, copying the books
*   3) If we're doing client-side sorting, then sort all the books within each group
*
*   On pages like https://bloomlibrary.org/bible/ims-motionbook-templates, this is pretty expensive (about 5 seconds of script time on a fast desktop with empty cache).
*   Note that on fast desktop, I was not able to measure a significant difference between client-side sorting and no client-side sorting. In other words,
*   what is expensive is retrieving all the books, not the actual client-side sorting.
*
*   Alternatively, we could
*       1) query for a list of all languages that match the query
*       2) create lazy UI groups for each language
*       3) as needed, do the query+sort for each language
*
*   This might give a more responsive page, and would work in the future when we don't have to do client-side
*   sorting whereas the current approach will need to be re-organized.
*
*   Possibly, we might be able to retrieve less fields initially, for sorting purposes, then retrieve more as needed?
---------------------------------------------------------------------------------------------------------------- */

export const ByLanguageGroups: React.FunctionComponent<{
    titlePrefix: string;
    collection: ICollection;
    reportBooksAndLanguages?: (bookCount: number, langCount: number) => void;
}> = (props) => {
    const {
        waiting,
        languagesWithTheseBooks,
        rows,
    } = useGetLanguagesWithTheseBooks(
        props.collection,
        props.reportBooksAndLanguages
    );

    if (waiting) {
        return <React.Fragment />;
    }
    return (
        <React.Fragment>
            {languagesWithTheseBooks.map((l) => {
                const books = rows.get(l.isoCode)!;
                return (
                    <BookGroup
                        key={l.isoCode}
                        title={`${props.titlePrefix} ${
                            getDisplayNamesForLanguage(l).combined
                        }`}
                        predeterminedBooks={books}
                        contextLangTag={l.isoCode}
                        rows={999}
                    />
                );
            })}
        </React.Fragment>
    );
};

export function useGetLanguagesWithTheseBooks(
    collection: ICollection,
    reportBooksAndLanguages?: (bookCount: number, langCount: number) => void
) {
    const languagesWithoutGroups = collection.languagesWithoutGroups;
    const filter: IFilter = collection.filter!;
    const searchResults = useSearchBooks(
        {
            include: "langPointers",
            limit: 1000000, // we want them all!
        },
        filter
        // NO! We don't want to sort on this top level.
        // We need to wait  until we have divided into language groups since each group will have its own title language.
        // collection.orderingScheme
    );
    // The combination of useRef and useEffect allows us to run the search once
    //    const rows = useRef<Map<string, { phash: string; book: IBasicBookInfo }>>(
    const [langTagToBooks, setLangTagToBooks] = useState(
        new Map<string, IBasicBookInfo[]>()
    );
    const waiting = searchResults.waiting;
    useEffect(() => {
        if (!waiting) {
            const mapOfLangToBookArray = groupBooksByLanguage(
                searchResults.books,
                filter.feature
            );
            sortBooksWithinEachLanguageRow(
                mapOfLangToBookArray,
                collection.orderingScheme
            );
            setLangTagToBooks(mapOfLangToBookArray);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        // Including this:
        //   searchResults.books,
        // leads to an infinite loop that I haven't been able to figure out
        // You get it by typing "covid" into search, which then redirect to this page.
        // We can get away without it because the books.length will change when the query comes back
        searchResults.books.length,
        waiting,
    ]);
    const { languagesByBookCount } = useContext(CachedTablesContext);
    const languagesWithTheseBooks = useMemo(
        () =>
            languagesWithGroups(
                languagesByBookCount,
                langTagToBooks,
                languagesWithoutGroups
            ),
        [languagesByBookCount, langTagToBooks, languagesWithoutGroups]
    );
    // When some languages get no group, the page's count covers only the languages it shows and
    // the books found in them. Otherwise it is the query's own count, as before.
    const { bookCount: totalBookCount, langCount } =
        languagesWithoutGroups?.length && langTagToBooks.size
            ? countBooksAndLanguagesShown(
                  languagesWithTheseBooks,
                  searchResults.books
              )
            : {
                  bookCount: searchResults.totalMatchingRecords,
                  langCount: langTagToBooks.size,
              };
    useEffect(() => {
        if (reportBooksAndLanguages && !waiting) {
            reportBooksAndLanguages(totalBookCount, langCount);
        }
    }, [totalBookCount, langCount, reportBooksAndLanguages, waiting]);
    return {
        waiting,
        languagesWithTheseBooks,
        rows: langTagToBooks,
    };
}

// The languages to show a row or card for, sorted by name: each language in `allLanguages` that has
// books in `langTagToBooks` and is not in `languagesWithoutGroups`, then the books with no language,
// if there are any. A book shows on the page as long as one of its languages is shown.
export function languagesWithGroups(
    allLanguages: ILanguage[],
    langTagToBooks: Map<string, IBasicBookInfo[]>,
    languagesWithoutGroups?: string[]
): ILanguage[] {
    const hasBooks = (isoCode: string) => !!langTagToBooks.get(isoCode)?.length;
    const result = allLanguages
        .filter(
            (l) =>
                hasBooks(l.isoCode) &&
                !languagesWithoutGroups?.includes(l.isoCode)
        )
        .sort((x, y) =>
            getDisplayNamesForLanguage(x).combined.localeCompare(
                getDisplayNamesForLanguage(y).combined
            )
        );
    if (hasBooks(kTagForNoLanguage)) {
        result.push({
            name: "", // Doesn't matter; it won't show up anywhere. Language.ts has code to get the right label.
            isoCode: kTagForNoLanguage,
            usageCount: 0,
            objectId: "",
        });
    }
    return result;
}

// The number of languages in `shownLanguages`, and the number of `books` in at least one of them
// (a book with no language counts when the group of books with no language is shown). This counts
// the query's records, as the query's own count and each language card's count do, so a book that a
// row leaves out as a near-duplicate of another still counts.
function countBooksAndLanguagesShown(
    shownLanguages: ILanguage[],
    books: IBasicBookInfo[]
): { bookCount: number; langCount: number } {
    const shownTags = new Set(shownLanguages.map((l) => l.isoCode));
    const bookCount = books.filter((b) =>
        b.languages?.length
            ? b.languages.some((l) => shownTags.has(l.isoCode))
            : shownTags.has(kTagForNoLanguage)
    ).length;
    return { bookCount, langCount: shownLanguages.length };
}

// Makes a row of books for each language that some book is in. A book goes in the row of each of its
// languages, except that when the collection is filtered by a language-dependent feature, it goes
// only in the rows of the languages it has that feature in.
export function groupBooksByLanguage(
    books: IBasicBookInfo[],
    feature?: string
): Map<string, IBasicBookInfo[]> {
    const arbitraryMaxLangsPerBook = 20;
    const needLangCheck = feature && featureIsLanguageDependent(feature);
    const mapOfLangToBookArray = new Map<string, IBasicBookInfo[]>();
    // for b in books
    // for langIndex = 1... arbitraryMaxLangsPerBook
    // lang = book.langs[langIndex]
    // if x[lang][b.comparisonKey] is missing, add x[lang][b.phash].
    // So the first book (in each set with the same comparisonKey) that has a particular language wins.
    books.forEach((book) => {
        let isBookAdded = false;
        const key = DefaultBookComparisonKeyIgnoringLanguages(book);
        const addBookToLang = (langCode: string) => {
            isBookAdded = true;
            if (!mapOfLangToBookArray.get(langCode)) {
                mapOfLangToBookArray.set(langCode, []);
            }
            const booksInLang = mapOfLangToBookArray.get(langCode)!;
            if (
                key === undefined || // if we can't come up with a key, just add this book to the row
                !booksInLang.find(
                    // do we already have a similar book for this row?
                    (book) =>
                        key === DefaultBookComparisonKeyIgnoringLanguages(book)
                )
            ) {
                // shallow copy this so that it's easier to debug issues related to the sortKey we may add to each version of the book depending on the language of the row (if the selected ordering scheme sorts by title).
                booksInLang.push(Object.assign({}, book));
            }
        };
        for (
            let langIndex = 0;
            langIndex < arbitraryMaxLangsPerBook;
            langIndex++
        ) {
            const langCode = book.languages[langIndex]?.isoCode;
            if (langCode) {
                // When filtering by feature, a book only gets added to the list for a given language
                // if it has the feature IN THAT LANGUAGE (BL-9257)
                if (needLangCheck) {
                    if (
                        !bookHasFeatureInLanguage(
                            book.features,
                            feature!,
                            langCode
                        )
                    ) {
                        continue; // don't want this book in this language list.
                    }
                }
                addBookToLang(langCode);
            }
        }
        if (!isBookAdded) {
            // This handles two very distinct use cases.
            //
            // 1. The book has no language at all. This is what we refer to in the UI as a "Picture Book (no text)".
            //    In a context where we are listing out the languages (by-language-card/by-language-group),
            //    this will get its own "language" card/group. The query logic knows how to count and display these.
            if (!book.languages || book.languages.length === 0)
                addBookToLang(kTagForNoLanguage);
            // 2. The book has one or more languages, but none of those match the language-specific feature
            //    we are displaying.
            //
            //    Book may have been uploaded without user setting the collection language for sign language.
            //    (Note: Not really the case anymore. Uploading as a sign language book requires the SL language code to be set,
            //    in both Bloom editor and in BulkUpload. However, still could be possible for the SL feature to be manually added
            //    after the fact, and if you don't specify the lang code (and the Staff Panel doesn't let you...),
            //    that'd lead to this case. [JS])
            //    We still want it to show up somewhere in the sign language collection page.
            //    We don't know how this can happen for any feature other than sign language, but
            //    there are a few cases where it does, so we decided to allow it for all of them
            //    so at least every book with the feature gets listed somehow.
            //
            //    When working on this Oct 2023, I (AP) discovered there are many (43) talking books
            //    with a mismatch of language feature tags. Some are simply missing the language tag
            //    for some of the languages in the book. For example, a book with English audio/text,
            //    Tok Pisin audio/text, and Hakö text was only tagged as having Hakö though the feature
            //    array was correctly set as talkingBook, talkingBook:en, talkingBook:tpi.
            //
            //    Note, this was originally implemented with an "Unknown" language group at the end,
            //    but that didn't play well with the by-language-card layout/logic. Specifically, there
            //    is no (reasonable) way for the query logic to count or query for this special case directly.
            //    So now we just add it to *some* language group.
            else addBookToLang(book.lang1Tag || book.languages[0].isoCode);
        }
    });
    return mapOfLangToBookArray;
}

function sortBooksWithinEachLanguageRow(
    rows: Map<string, IBasicBookInfo[]>,
    orderingScheme?: BookOrderingScheme
) {
    rows.forEach((books: IBasicBookInfo[], languageId: string) => {
        doExpensiveClientSideSortingIfNeeded(books, orderingScheme, languageId);
    });
}
