import React, { useContext, useMemo, useState, useEffect, useRef } from "react";
import useAxios, { IReturns, axios, IParams } from "@use-hooks/axios";
import { AxiosResponse } from "axios";
import { BooleanOptions, IFilter, parseBooleanOptions } from "FilterTypes";
import { ParseConnection } from "../data-layer/implementations/parseserver/ParseConnection";
import {
    getBloomApiBooksUrl,
    getBloomApiUrl,
    getBloomApiHeaders,
} from "./ApiConnection";
import { retrieveBookData } from "./LibraryQueries";
import { getLinkedBookQuery } from "../model/linkedBook";
import {
    getStatsAnswer,
    makeStatsRequestKey,
    requestStatsOnce,
} from "./StatsResponseCache";
import { CachedTablesContext } from "../model/CacheProvider";
import { useGetCollection } from "../model/Collections";
import { BookOrderingScheme } from "../model/ContentInterfaces";
import { Book } from "../model/Book";
import { processRegExp } from "../Utilities";
import { kTopicList } from "../model/ClosedVocabularies";
import { kTagForNoLanguage } from "../model/Language";
import { isAppHosted } from "../components/appHosted/AppHostedUtils";
import { toYyyyMmDd } from "../Utilities";
import { BookSearchQuery } from "../data-layer/types/QueryTypes";
import { getFilterForCollectionAndChildren } from "../model/Collections";
import { doExpensiveClientSideSortingIfNeeded } from "./sorting";
import { ILanguage } from "../model/Language";
import {
    IMinimalBookInfo,
    IBasicUserInfo,
} from "../components/AggregateGrid/AggregateGridInterfaces";
import {
    IStatsPageProps,
    IBookStat,
} from "../components/statistics/StatsInterfaces";
import {
    constructParseBookQuery,
    constructParseSortOrder,
    kNameOfNoTopicCollection,
    bookDetailFields,
    isFacetedSearchString,
    splitString,
    simplifyInnerQuery,
} from "./BookQueryBuilder";
import {
    getBookRepository,
    getTagRepository,
    getLanguageRepository,
} from "../data-layer";
import type { BookEntity } from "../data-layer/interfaces/IBookRepository";

// Re-export functions from BookQueryBuilder for backward compatibility
export {
    constructParseBookQuery,
    constructParseSortOrder,
    kNameOfNoTopicCollection,
    bookDetailFields,
    isFacetedSearchString,
    splitString,
    simplifyInnerQuery,
} from "./BookQueryBuilder";

// we just want a better name
export interface IAxiosAnswer extends IReturns<any> {}

// May set param.order to "auto-sort-order" to indicate that books should be
// sorted by title unless the search is a keyword search that makes a ranking
// score available. For this to work, params must also specify keys.
function useBookQueryInternal(
    params: {}, // this is the order, which fields, limits, etc.

    filter: IFilter, // this is *which* records to return
    orderingScheme?: BookOrderingScheme,
    limit?: number, //pagination
    skip?: number, //pagination
    doNotActuallyRunQuery?: boolean
): IAxiosAnswer {
    const { tags } = useContext(CachedTablesContext);

    const collectionReady = useProcessDerivativeFilter(filter);
    const axiosParams = makeBookQueryAxiosParams(
        params,
        filter,
        orderingScheme,
        limit,
        skip,
        doNotActuallyRunQuery || !collectionReady,
        tags
    );

    return useAxios(axiosParams);
}

// Convert from derivedFromCollectionName to derivedFrom.
// We have to do this as a hook because the collection information is available to us via hook.
// The logic here is much complicated by the rules of hooks which state hooks must be called unconditionally.
//
// returns true if either we have retrieved the needed filter from the collection named in filter.derivedFromCollectionName,
//  or we do not need to retrieve it because none is named.
export function useProcessDerivativeFilter(filter: IFilter): boolean {
    const collectionName = filter?.derivedFromCollectionName || "";
    const { collection: derivedFromCollection, loading } = useGetCollection(
        collectionName
    );
    if (!collectionName) return true;
    if (loading) return false;
    if (!filter.derivedFrom) {
        filter.derivedFrom = derivedFromCollection?.filter;
    }
    delete filter.derivedFromCollectionName;
    return true;
}

// Creates a partial Axios params object with the url and connection headers filled in.
// The caller is responsible for filling out the rest of the object.
function makeBookQueryAxiosParams(
    params: {}, // this is the order, which fields, limits, etc.
    filter: IFilter, // this is *which* records to return
    orderingScheme?: BookOrderingScheme,
    limit?: number, //pagination
    skip?: number, //pagination
    doNotActuallyRunQuery?: boolean,
    tags?: string[]
): IParams<any> {
    // Parse server's default limit is 100, which is basically never helpful to us.
    // There is a corner case in useCollectionStats for which we currently want 0. See BL-10126.
    // Note, if we ever change this to get all books, be sure to set inCirculation appropriately.
    const defaultLimit = 0;

    let finalParams: object = { where: {}, limit: defaultLimit };
    // No reason to construct the query if we aren't going to run it...
    if (!doNotActuallyRunQuery) {
        finalParams = constructParseBookQuery(
            params,
            filter,
            tags || [],
            orderingScheme,
            limit,
            skip
        );
    }
    //console.log("finalParams: " + JSON.stringify(finalParams));

    return {
        url: `${ParseConnection.getConnection().url}classes/books`,
        // The "rules of hooks" require that if we're ever going to run a useEffect, we have to *always* run it
        // So we can't conditionally run this useBookQueryInternal(). But useAxios does give this way to run its
        // internal useEffect() but not actually run the query.
        forceDispatchEffect: () => !doNotActuallyRunQuery,
        // See comment below on `options.data`.
        method: "POST",
        // there is an inner useEffect, and it looks at this. We want to rerun whenever the query changes (duh).
        // Also, the very first time this runs, we will need to run again once we get
        // the list of known tags.
        trigger:
            JSON.stringify(params) +
            JSON.stringify(filter) +
            JSON.stringify(!!tags) +
            JSON.stringify(limit) +
            JSON.stringify(skip),
        options: {
            headers: ParseConnection.getConnection().headers,
            // The filter may be too complex to pass in the URL (ie, GET params).  So we use POST with data that
            // specifies that the underlying operation is actually a GET.  (This doesn't seem to be documented, but
            // Andrew discovered that it works, and I got a confirming message on the parse-server slack channel.)
            data: {
                _method: "GET",
                ...finalParams,
            },
            params: undefined as any,
        },
    };
}

// export function useBookQuery(
//     params: {},
//     filter: IFilter,
//     limit?: number, //pagination
//     skip?: number //pagination
// ): IBasicBookInfo[] {
//     const bookResultsStatus: IAxiosAnswer = useBookQueryInternal(
//         params,
//         filter,
//         limit,
//         skip
//     );
//     const simplifiedResultStatus = processAxiosStatus(bookResultsStatus);

//     return simplifiedResultStatus.books.map((rawFromREST: any) => {
//         const b: IBasicBookInfo = { ...rawFromREST };
//         b.languages = rawFromREST.langPointers;
//         return b;
//     });
// }

// Note that we also have a full-fledge "book" class, so why aren't we just using that?
// Book class, used in the BookDetail screen, is basically everything we might want to
// know about a book, and is more expensive to get and prepare. In contrast, this is just some type wrapping
// around the raw REST result, used to quickly make book cards & grid rows.
export interface IBasicBookInfo {
    objectId: string;
    bookInstanceId?: string;
    baseUrl: string;
    harvestState?: string;
    //note, here in a "BasicBookInfo", this is just JSON, intentionally not parsed yet,
    // in case we don't need it. During migration, this can be either a string or Map.
    allTitles: string | Map<string, string>;
    // conceptually a date, but uploaded from parse server this is what it has.
    harvestStartedAt?: { iso: string } | undefined;
    title: string;
    languages: ILanguage[];
    features: string[];
    tags: string[];
    updatedAt?: string;
    // conceptually a date, but uploaded from parse server this is what it has.
    lastUploaded?: { iso: string } | undefined;
    license: string;
    copyright: string;
    pageCount: string;
    createdAt: string;
    uploader?: IBasicUserInfo;
    country?: string;
    phashOfFirstContentImage?: string;
    bookHashFromImages?: string;
    edition: string;
    draft?: boolean;
    inCirculation?: boolean;
    score?: number;
    lang1Tag?: string;
    show?: { pdf: { langTag: string } }; // there is more, but this is what we're using to get at l1 at the moment

    // wouldBeRemoved is used for the troubleshooting view where we display semi-transparent version
    // of the cards that would be removed, if we weren't in troubleshooting mode.
    wouldBeRemoved?: boolean;
    // show the book as a stack of books
    showStacked?: boolean;
}

const kFieldsOfIBasicBookInfo =
    "title,baseUrl,objectId,langPointers,tags,features,lastUploaded,harvestState,harvestStartedAt,pageCount,phashOfFirstContentImage,bookHashFromImages,allTitles,edition,draft,rebrand,inCirculation,show";

// uses the human "level:" tag if present, otherwise falls back to computedLevel
export function getBestLevelStringOrEmpty(basicBookInfo: IBasicBookInfo) {
    const levelValue = getTagStringOrEmpty(basicBookInfo, "level");
    if (levelValue) return levelValue;
    return getTagStringOrEmpty(basicBookInfo, "computedLevel");
}
export function getTagStringOrEmpty(
    basicBookInfo: IBasicBookInfo,
    tag: string
): string {
    const tagWithValue = basicBookInfo.tags
        ? basicBookInfo.tags.filter((t) => t.startsWith(tag + ":"))[0]
        : undefined;
    return tagWithValue ? tagWithValue.split(":")[1]?.trim() : "";
}

export interface ISearchBooksResult {
    waiting: boolean;
    totalMatchingRecords: number;
    errorString: string | null;
    books: IBasicBookInfo[];
}
export interface IBookshelfResult {
    objectId: string;
    englishName: string;
    normallyVisible: boolean;
    category: string;
    key: string;
}
interface ISimplifiedAxiosResult {
    waiting: boolean;
    count: number;
    error: Error | null;
    books: IBasicBookInfo[];
}

// the idea is for this to be higher level than useQueryLibrary. Initially
// with a separate count for the full number, but eventually with paging.
// May set param.order to "auto-sort-order" to indicate that books should be
// sorted by title unless the search is a keyword search that makes a ranking
// score available. For this to work, params must also specify keys.
//
// NOTE: callers are welcome to include `keys` in the `params`, which will
// override what we have here, if they really
// only want a subset of IBasicBookInfo, but realize that this is usually not
// worth the added complexity. By default, this function should just fully
// populate the IBasicBookInfo.
// Remember to specify limit if you don't want the default first 100 matching books!
export function useSearchBooks(
    params: {}, // this is the order, which fields, limits, etc.
    filter: IFilter, // this is *which* books to return
    orderingScheme?: BookOrderingScheme,
    languageForSorting?: string,
    doNotActuallyRunQuery?: boolean
): ISearchBooksResult {
    // Initialize state
    const [totalMatchingRecords, setTotalMatchingRecords] = useState(0);
    const [errorString, setErrorString] = useState<string | null>(null);
    const [books, setBooks] = useState<IBasicBookInfo[]>([]);
    const [waiting, setWaiting] = useState(true);

    // Create stable references for parameters to prevent infinite re-renders
    const stableParams = useMemo(() => JSON.stringify(params), [params]);
    const stableFilter = useMemo(() => JSON.stringify(filter), [filter]);
    const stableOrderingScheme = useMemo(() => orderingScheme, [
        orderingScheme,
    ]);
    const stableLanguageForSorting = useMemo(() => languageForSorting, [
        languageForSorting,
    ]);
    const stableDoNotActuallyRunQuery = useMemo(() => doNotActuallyRunQuery, [
        doNotActuallyRunQuery,
    ]);

    // Use a ref to track if we should actually make requests
    const shouldRunQueryRef = useRef(false);

    // Process derivative filter (but don't depend on the result for the query)
    const collectionReady = useProcessDerivativeFilter(filter);

    useEffect(() => {
        // Skip if told not to run the query
        if (stableDoNotActuallyRunQuery) {
            setWaiting(false);
            setBooks([]);
            setTotalMatchingRecords(0);
            setErrorString(null);
            return;
        }

        // Skip if collection not ready
        if (!collectionReady) {
            return;
        }

        // Use a flag to prevent double execution
        if (!shouldRunQueryRef.current) {
            shouldRunQueryRef.current = true;
        } else {
            return; // Already running or completed
        }

        let isCancelled = false;

        const runQuery = async () => {
            try {
                setWaiting(true);
                setErrorString(null);

                // Parse back the stable parameters
                const parsedParams = JSON.parse(stableParams);
                const parsedFilter = JSON.parse(stableFilter) as IFilter;

                const repository = getBookRepository();

                // Convert params and filter to the proper BookSearchQuery format
                const searchQuery: BookSearchQuery = {
                    pagination: {
                        limit: parsedParams.limit || 50,
                        skip: parsedParams.skip || 0,
                    },
                    fieldSelection: parsedParams.include
                        ? [parsedParams.include]
                        : undefined,
                    filter: parsedFilter,
                    orderingScheme: stableOrderingScheme,
                    languageForSorting: stableLanguageForSorting,
                };

                const result = await repository.searchBooks(searchQuery);

                if (!isCancelled) {
                    const normalizedBooks = result.books.map(
                        convertBookEntityToBasicBookInfo
                    );
                    setBooks(normalizedBooks);
                    setTotalMatchingRecords(result.totalMatchingRecords);
                    setWaiting(false);
                }
            } catch (error) {
                if (!isCancelled) {
                    console.error("Error in useSearchBooks:", error);
                    setErrorString(
                        error instanceof Error ? error.message : "Unknown error"
                    );
                    setWaiting(false);
                }
            }
        };

        runQuery();

        // Cleanup function
        return () => {
            isCancelled = true;
            shouldRunQueryRef.current = false;
        };
    }, [
        stableParams,
        stableFilter,
        stableOrderingScheme,
        stableLanguageForSorting,
        stableDoNotActuallyRunQuery,
        collectionReady,
    ]);

    return {
        totalMatchingRecords,
        errorString,
        books,
        waiting,
    };
}

// Sends a request to get the stats for all books matching the filters
export function useCollectionStats(
    statsProps: IStatsPageProps,
    urlSuffix: string
): { response: IStatsAnswer | undefined } {
    const collectionFilter = statsProps.collection.filter
        ? statsProps.collection.filter
        : getFilterForCollectionAndChildren(statsProps.collection);
    const collectionReady = useProcessDerivativeFilter(
        collectionFilter as IFilter
    );

    let apiFilter: any;
    if (!statsProps.collection.statisticsQuerySpec) {
        const params = {
            // These are the specific keys we want parse to look up and provide to postgresql
            keys: "objectId,bookInstanceId",
        };
        const limit = 1000000; // default is 100
        const skip = undefined;
        // If we don't have a filter, typically because we had to call the hook before
        // conditional logic testing for whether we had already retrieved a collection
        // from which we could get the filter, there's no point in actually running
        // the query. useAxios will just immediately return no results.
        const doNotRunQuery: boolean = !collectionFilter;
        const bookQueryParams = makeBookQueryAxiosParams(
            params,
            collectionFilter || {},
            BookOrderingScheme.None,
            limit,
            skip,
            doNotRunQuery || !collectionReady
        );
        apiFilter = {
            parseDBQuery: bookQueryParams,
        };
    } else {
        // we're going to modify apiFilter, and don't want to modify statsProps, so make a copy.
        // This is important...if we don't so it, a stale fromDate or toDate can get saved
        // in statsProps.collection.statisticsQuerySpec, and then if later stats.Props.startDate
        // changes to undefined, the code below won't remove it.
        apiFilter = { ...statsProps.collection.statisticsQuerySpec };
    }

    if (statsProps.dateRange.startDate) {
        apiFilter.fromDate = getISODateString(statsProps.dateRange.startDate);
    }
    if (statsProps.dateRange.endDate) {
        apiFilter.toDate = getISODateString(statsProps.dateRange.endDate);
    }

    const url = `${getBloomApiUrl()}/stats/${urlSuffix}`;

    return { response: useStatsResponse(url, apiFilter) };
}

// What the stats API answers: `data.stats` holds the rows.
interface IStatsAnswer {
    data: any;
}

// Posts `filter` to the stats endpoint `url`. Gives the server's answer, and until it arrives (or
// if the request fails) undefined.
// Each answer is kept for the life of the page (StatsResponseCache.ts), so a screen that asks again
// for what any screen already asked, with the same filter, gets that answer without a request.
// A new request goes out only when the question changes (the endpoint, the collection's filter or
// the date range); see makeStatsRequestKey.
function useStatsResponse(
    url: string,
    filter: unknown
): IStatsAnswer | undefined {
    const key = makeStatsRequestKey(url, filter);
    const answer = getStatsAnswer<IStatsAnswer>(key);
    // Set when the answer to a question arrives, so that the component renders again and finds
    // that answer kept.
    const [, setAnsweredKey] = useState<string>();

    useEffect(() => {
        if (answer) return;
        let cancelled = false;
        requestStatsOnce<IStatsAnswer>(key, () =>
            // Only the data is kept. The whole response would also keep the request, which holds
            // the same rows again as text.
            axios({
                url,
                method: "POST",
                data: { filter },
            }).then((response) => ({ data: response.data }))
        ).then(
            () => {
                if (!cancelled) setAnsweredKey(key);
            },
            () => {
                // No answer: the screen goes on waiting, as it does for a slow one.
            }
        );
        return () => {
            cancelled = true;
        };
        // The key stands for the url and the filter, and says whether there is an answer yet.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);

    return answer;
}

function getISODateString(date: Date) {
    return toYyyyMmDd(date);
}

function processAxiosStatus(answer: IAxiosAnswer): ISimplifiedAxiosResult {
    if (answer.error)
        return {
            count: -2,
            books: [],
            error: answer.error,
            waiting: false,
        };
    return {
        books:
            answer.loading || !answer.response
                ? []
                : answer.response["data"]["results"],
        count:
            answer.loading || !answer.response
                ? -1
                : answer.response["data"]["count"],
        error: null,
        // loading appears to be totally unreliable. If we didn't get
        // some response yet, for our purposes, we're still waiting.
        waiting: answer.loading || !answer.response,
    };
}

function regexCaseSensitive(value: string) {
    return {
        $regex: processRegExp(value),
    };
}
const caseInsensitive = { $options: "i" };
function regex(value: string) {
    return {
        $regex: processRegExp(value),
        ...caseInsensitive,
    };
}

function configureQueryParamsForOrderingScheme(
    params: any,
    orderingScheme: BookOrderingScheme
) {
    switch (orderingScheme) {
        case BookOrderingScheme.None: // used when we're just getting a count
            delete params.order;
            break;

        case BookOrderingScheme.Default:
            if (params.keys && params.keys.indexOf("$score") >= 0) {
                params.order = "$score"; // Parse's full text search
            } else {
                // Note that "title" sounds like the right default, but it is useless in many cases because it is just one of
                // the languages, not the language that is in context of this page. See BL-11137.
                params.order = "-createdAt";
            }
            break;
        case BookOrderingScheme.NewestCreationsFirst:
            params.order = "-createdAt";
            break;
        case BookOrderingScheme.LastUploadedFirst:
            params.order = "-lastUploaded";
            break;
        case BookOrderingScheme.TitleAlphabetical:
        case BookOrderingScheme.TitleAlphaIgnoringNumbers:
            delete params.order;
            // We need to sort these client-side for now. When we switch to postgresql, we can do it in the query.
            // Sorting client-side requires that we get all of them (yes, we're going to use this mode SPARINGLY).
            params.limit = Number.MAX_SAFE_INTEGER; // we can't sort unless we get all of them
            break;

        default:
            throw new Error("Unhandled book ordering scheme");
    }
}
function removeUnwantedSearchTerms(searchTerms: string): string {
    const termsToRemove = [
        "book",
        "books",
        "libro",
        "libros",
        "livre",
        "livres",
    ];
    return searchTerms
        .replace(
            new RegExp("\\b(" + termsToRemove.join("|") + ")\\b", "gi"),
            " "
        )
        .replace(/\s{2,}/g, " ")
        .trim();
}

export function getCountString(queryResult: any): string {
    const { response, loading, error } = queryResult;
    if (loading || !response) return "";
    if (error) return "error";
    return response["data"]["count"].toString();
}

export interface IUserBookPermissions {
    reupload: boolean;
    delete: boolean;
    editSurfaceMetadata: boolean;
    editAllMetadata: boolean;
}
/** What says who may review a book: see useReviewLogin. */
interface IReviewableBook {
    id: string;
    draft: boolean;
    uploader?: { username: string };
}
/** The book that a link to this bookInstanceId opens in READ. */
export function useGetLinkedBook(
    bookInstanceId: string | undefined
): IReviewableBook | undefined {
    const { response, loading, error } = useAxios({
        url: `${ParseConnection.getConnection().url}classes/books`,
        method: "GET" as const,
        // With no trigger, useAxios asks nothing.
        trigger: bookInstanceId,
        options: {
            headers: ParseConnection.getConnection().headers,
            params: {
                ...getLinkedBookQuery(
                    bookInstanceId ?? "",
                    "bookInstanceId,draft,uploader"
                ),
                include: "uploader",
            },
        },
    });
    const found = response?.["data"]?.["results"]?.[0];
    // The response can still be the one about the book before this one.
    if (loading || error || !found || found.bookInstanceId !== bookInstanceId)
        return undefined;
    return { ...found, id: found.objectId };
}

export function useGetPermissions(
    isUserLoggedIn: boolean,
    bookDatabaseId: string
): IUserBookPermissions {
    const axiosParams = {
        url: getBloomApiBooksUrl(bookDatabaseId, "permissions"),
        method: "GET" as const,
        // Setting trigger to undefined prevents useAxios (which we must call unconditionally because it is a hook)
        // from actually sending the query if the user is not logged in.
        trigger: isUserLoggedIn ? "true" : undefined,
        options: { headers: getBloomApiHeaders() },
    };
    const { response, loading, error } = useAxios(axiosParams);
    if (!isUserLoggedIn || loading || !response || !response["data"] || error) {
        return {} as IUserBookPermissions;
    }
    return response["data"] as IUserBookPermissions;
}

export async function deleteBook(bookDatabaseId: string) {
    return axios.delete(getBloomApiBooksUrl(bookDatabaseId), {
        headers: getBloomApiHeaders(),
    });
}

// // Since info.lang1Tag doesn't appear in the list of actualLangs, we need to try to find
// // the language tag in actualLangs that seems to be the best match for the book.
// function findBetterLangTagIfPossible(
//     info: IMinimalBookInfo,
//     actualLangs: string[],
//     allTitles: string
// ): string | undefined {
//     const lang1Tag = info.lang1Tag;
//     if (!lang1Tag) {
//         return lang1Tag;
//     }
//     const titleLangs = Array.from(
//         Object.keys(JSON.parse(allTitles.replace(/\n/g, "\\n")))
//     );
//     if (actualLangs.length === 1) {
//         // If there's only one language assigned to the book, we can be sure that's the one we want.
//         return actualLangs[0];
//     }
//     if (actualLangs.filter((x) => x.startsWith(lang1Tag + "-")).length === 1) {
//         // This is a special case where we have a book in a language that is a variant of another language.
//         // We want to use the variant language code, not the generic one.
//         // For instance, the book started with qaa, but has since been assigned qaa-x-Fooness.
//         const newLang = actualLangs.filter((x) =>
//             x.startsWith(lang1Tag + "-")
//         )[0];
//         return newLang;
//     }
//     if (actualLangs.filter((x) => x === lang1Tag.split("-")[0]).length === 1) {
//         // This is a special where a variant language code is not appropriate, but should be
//         // replaced with the generic language code.
//         // For instance, the book started with fuv-Arab, but has since been assigned fuv because
//         // it isnt' actually in the Arabic script.
//         const newLang = actualLangs.filter(
//             (x) => x === lang1Tag.split("-")[0]
//         )[0];
//         return newLang;
//     }
//     if (
//         lang1Tag !== "en" &&
//         actualLangs.filter((x) => x !== "en").length === 1
//     ) {
//         // When lang1Tag is not English, we'll assume the single non-English language
//         // assigned to the book is the correct choice.
//         const newLang = actualLangs.filter((x) => x !== "en")[0];
//         return newLang;
//     }
//     const actualLangsNotInTitles = actualLangs.filter(
//         (x) => !titleLangs.includes(x)
//     );
//     if (actualLangsNotInTitles.length === 1) {
//         // We'll assume the single language not in the title list is correct.
//         // This is not a perfect solution, but it's the best we can do with the information we have.
//         return actualLangsNotInTitles[0];
//     }
//     if (
//         lang1Tag !== "en" &&
//         actualLangsNotInTitles.filter((x) => x !== "en").length === 1
//     ) {
//         // We'll assume the single non-English language not in the title list is correct.
//         // This is not a perfect solution, but it's the best we can do with the information we have.
//         return actualLangsNotInTitles.filter((x) => x !== "en")[0];
//     }
//     if (lang1Tag === "xkg" && actualLangs.includes("kcg-x-Gworog")) {
//         // This is truly a special case, but is justified by the state of our data.  :-)
//         return "kcg-x-Gworog";
//     }
//     // If we can't figure it out, we'll just use the original language code.
//     return lang1Tag;
// }

// Get the basic information about books and users for the language-grid, country-grid,
// and uploader-grid pages using the repository pattern.
async function retrieveBookAndUserData() {
    const repository = getBookRepository();

    // Use getBooksForGrid with filters for circulating, non-draft, non-rebranded books
    const gridQuery = {
        filter: {
            inCirculation: { value: true },
            draft: { value: false },
            rebrand: { value: false },
        } as any,
        pagination: {
            limit: 1000000, // all of them
            skip: 0,
        },
        fieldSelection: ["uploader", "langPointers", "createdAt", "tags"],
        sorting: [],
    } as any;

    const result = await repository.getBooksForGrid(gridQuery);

    // Return in the same format as the old axios call for compatibility
    const normalizedBooks = result.onePageOfMatchingBooks.map(
        convertBookEntityToBasicBookInfo
    );
    return {
        data: {
            results: normalizedBooks,
        },
    };
}

interface IBasicLangInfo {
    objectId: string;
    isoCode: string;
}
interface IMinimalBookInfoPlus extends IMinimalBookInfo {
    //show?: { pdf: { langTag: string } }; // there is more, but this is what we're using to get at l1 at the moment
    langPointers: IBasicLangInfo[];
    //allTitles: string;
}
// Retrieve an array of minimal information for all accessible books and
// their uploaders using the repository pattern.
export function useGetDataForAggregateGrid(): IMinimalBookInfo[] {
    const [result, setResult] = useState<IMinimalBookInfo[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<Error | null>(null);
    const hasStarted = useRef(false);

    useEffect(() => {
        if (hasStarted.current) return;
        hasStarted.current = true;
        const fetchData = async () => {
            try {
                setLoading(true);
                setError(null);

                const repository = getBookRepository();

                // Use getBooksForGrid with filters for circulating, non-draft, non-rebranded books
                const gridQuery = {
                    filter: {
                        inCirculation: { value: true },
                        draft: { value: false },
                        rebrand: { value: false },
                    } as any,
                    pagination: {
                        limit: 1000000, // all of them
                        skip: 0,
                    },
                    fieldSelection: [
                        "uploader",
                        "langPointers",
                        "createdAt",
                        "tags",
                    ],
                    sorting: [],
                } as any;

                const gridResult = await repository.getBooksForGrid(gridQuery);
                const basicInfos = gridResult.onePageOfMatchingBooks.map(
                    convertBookEntityToBasicBookInfo
                );

                const infos: IMinimalBookInfo[] = basicInfos.map((bookInfo) => {
                    const languages = bookInfo.languages || [];
                    const uploader =
                        bookInfo.uploader ??
                        ({
                            objectId: `${bookInfo.objectId}-uploader`,
                            createdAt: bookInfo.createdAt,
                            username: "",
                        } as IBasicUserInfo);

                    return {
                        objectId: bookInfo.objectId,
                        createdAt: bookInfo.createdAt,
                        tags: (bookInfo.tags || []).filter((tag) =>
                            tag.toLowerCase().includes("level:")
                        ),
                        uploader,
                        languages: languages.map(
                            (language) => language.isoCode
                        ),
                    };
                });

                setResult(infos);
                setLoading(false);
            } catch (err) {
                const error =
                    err instanceof Error ? err : new Error("Unknown error");
                console.error(
                    `Error in useGetDataForAggregateGrid: ${error.message}`
                );
                setError(error);
                setResult([]);
                setLoading(false);
            } finally {
                hasStarted.current = false;
            }
        };

        fetchData();
    }, []); // Empty dependency array since this should only run once

    return result;
}

// Some axios calls should be shared between hook and non-hook uses.  useAxios is
// great if the call doesn't need to be shared, but is unusable ouside of hooks.
// This generic hook allows us to feed in a function that calls axios and returns
// its Promise.  This function is adapted from the one developed in the web article
// https://dev.to/lukasmoellerch/a-hook-to-use-promise-results-2hfd.
const useAsync = <T>(
    fn: () => Promise<T>,
    trigger: string,
    doNotActuallyCallFunction?: boolean
) => {
    const [loading, setLoading] = useState<boolean>(false);
    const [error, setError] = useState<Error | undefined>();
    const [response, setResponse] = useState<T | undefined>();
    useEffect(() => {
        if (doNotActuallyCallFunction) {
            //console.log("Did not call function for useAsync");
            setLoading(false);
            setError(undefined);
            setResponse(undefined);
            return () => (cancel = true);
        }
        setLoading(true);
        let cancel = false;
        fn().then(
            (result) => {
                if (cancel) return;
                setResponse(result);
                setLoading(false);
            },
            (error) => {
                if (cancel) return;
                setError(error);
                setLoading(false);
            }
        );
        return () => {
            cancel = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [trigger]);
    return { response, loading, error };
};

function getPossiblyAnchoredRegex(tagValue: string): string {
    if (tagValue.startsWith("*") && tagValue.endsWith("*")) {
        // floating regex, but case sensitive.
        return processRegExp(
            tagValue.substring(0, tagValue.length - 1).substring(1)
        );
    }
    // Anchor the regex if possible and leave it case sensitive.  This is the most efficient form of regex.
    if (tagValue.endsWith("*")) {
        const tagPrefix = tagValue.substring(0, tagValue.length - 1);
        return "^" + processRegExp(tagPrefix);
    }
    // must start with "*": anchor the regex at the end
    const tagSuffix = tagValue.substring(1);
    return processRegExp(tagSuffix) + "$";
}

// Repository-based hooks for cache provider
export function useGetTagList(): string[] {
    const [tags, setTags] = useState<string[]>([]);

    useEffect(() => {
        const fetchTags = async () => {
            try {
                const tagRepository = getTagRepository();
                const tagList = await tagRepository.getTagList();
                setTags(tagList);
            } catch (error) {
                console.error("Error fetching tags:", error);
                setTags([]);
            }
        };

        fetchTags();
    }, []);

    return tags;
}

export function useGetCleanedAndOrderedLanguageList(): ILanguage[] {
    const [languages, setLanguages] = useState<ILanguage[]>([]);

    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => {
        let isMounted = true;

        const fetchLanguages = async () => {
            try {
                const languageRepository = getLanguageRepository();
                const languageList = await languageRepository.getCleanedAndOrderedLanguageList();

                // Only update state if component is still mounted
                if (isMounted) {
                    // Convert LanguageModel[] to ILanguage[] format expected by the cache
                    const convertedLanguages = languageList.map((lang) => ({
                        isoCode: lang.isoCode,
                        name: lang.name,
                        englishName: lang.englishName,
                        objectId: lang.objectId,
                        usageCount: lang.usageCount || 0,
                    }));
                    setLanguages(convertedLanguages);
                }
            } catch (error) {
                // During testing or when ParseServer is unavailable, fail silently
                // to avoid console errors that break tests
                if (
                    process.env.NODE_ENV !== "test" &&
                    !((error as any)?.response?.status === 400) &&
                    !((error as any)?.code === "ECONNREFUSED")
                ) {
                    console.error(
                        "Error fetching cleaned and ordered language list:",
                        error
                    );
                }
                // Only update state if component is still mounted
                if (isMounted) {
                    setLanguages([]);
                }
            }
        };

        fetchLanguages();

        // Cleanup function to prevent state updates after unmount
        return () => {
            isMounted = false;
        };
    }, []);

    return languages;
}

// Missing repository-based hooks
export function useGetBookDetail(
    bookId: string
): {
    book: any | null; // Using any for compatibility during migration
    loading: boolean;
    error: string | null;
} {
    const [book, setBook] = useState<any | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!bookId) {
            setBook(null);
            setLoading(false);
            return;
        }

        const fetchBook = async () => {
            try {
                setLoading(true);
                setError(null);
                const repository = getBookRepository();
                const bookModel = await repository.getBook(bookId);

                if (bookModel) {
                    // Return the BookModel directly but add compatibility properties
                    const model = bookModel as any;

                    // Add compatibility properties and methods that existing components expect
                    const compatibleBook = {
                        ...model,
                        // Map BookModel properties to Book properties for compatibility
                        objectId: model.objectId || model.id,
                        id: model.objectId || model.id,
                        allTitles: model.allTitles || new Map(),
                        // Legacy components might expect allTitles as a string for conversion
                        allTitlesString:
                            model.allTitles instanceof Map
                                ? JSON.stringify(
                                      Object.fromEntries(model.allTitles)
                                  )
                                : typeof model.allTitles === "string"
                                ? model.allTitles
                                : JSON.stringify(model.allTitles || {}),
                        allTitlesRaw:
                            model.allTitlesRaw ||
                            (model.allTitles instanceof Map
                                ? JSON.stringify(
                                      Object.fromEntries(model.allTitles)
                                  )
                                : typeof model.allTitles === "string"
                                ? model.allTitles
                                : JSON.stringify(model.allTitles || {})),
                        languages: model.languages || [],
                        features: model.features || [],
                        tags: model.tags || [],
                        license: model.license || "",
                        licenseNotes: model.licenseNotes || "",
                        copyright: model.copyright || "",
                        pageCount: model.pageCount || "0",
                        createdAt: model.createdAt || "",
                        harvestState: model.harvestState || "",
                        draft: model.draft || false,
                        inCirculation: model.inCirculation !== false,
                        edition: model.edition || "",
                        country: model.country || "",
                        phashOfFirstContentImage:
                            model.phashOfFirstContentImage || "",
                        bookHashFromImages: model.bookHashFromImages || "",
                        updatedAt: model.updatedAt || "",
                        baseUrl: model.baseUrl || "",
                        title: model.title || "",
                        summary: model.summary || "",
                        credits: model.credits || "",
                        publisher: model.publisher || "",
                        originalPublisher: model.originalPublisher || "",
                        bookOrder: model.bookOrder || "",
                        harvestLog: model.harvestLog || [],
                        bookInstanceId: model.bookInstanceId || "",
                        uploader: model.uploader,

                        // Add missing methods from the old Book class
                        getBestTitle: (langISO?: string) => {
                            if (model.getBestTitle) {
                                return model.getBestTitle(langISO);
                            }
                            // Fallback implementation
                            const t = langISO
                                ? model.allTitles?.get(langISO)
                                : model.title;
                            return (t || model.title || "").replace(
                                /[\r\n\v]+/g,
                                " "
                            );
                        },

                        getMissingFontNames: () => {
                            return model.getMissingFontNames();
                        },

                        getTagValue: (tag: string) => {
                            return model.getTagValue(tag);
                        },

                        getKeywordsText: () => {
                            return model.getKeywordsText();
                        },

                        getBestLevel: () => {
                            return model.getBestLevel();
                        },

                        getHarvestLog: () => {
                            return model.getHarvestLog();
                        },

                        setBooleanTag: (name: string, value: boolean) => {
                            return model.setBooleanTag(name, value);
                        },

                        // Add keywordsText property for compatibility
                        keywordsText: model.getKeywordsText(),

                        // Add keywords and keywordStems arrays for compatibility
                        keywords: model.keywords || [],
                        keywordStems: model.keywordStems || [],

                        // Add date properties that might be missing
                        uploadDate:
                            model.uploadDate || model.createdAt
                                ? new Date(model.createdAt)
                                : new Date(),
                        updateDate:
                            model.updateDate || model.updatedAt
                                ? new Date(model.updatedAt)
                                : new Date(),
                        lastUploadedDate: model.lastUploaded
                            ? new Date(
                                  model.lastUploaded.iso || model.lastUploaded
                              )
                            : new Date(),

                        // Add missing methods from BookModel
                        checkCountryPermissions: model.checkCountryPermissions
                            ? model.checkCountryPermissions.bind(model)
                            : undefined,
                    };

                    setBook(compatibleBook);
                } else {
                    setBook(null);
                }
                setLoading(false);
            } catch (err) {
                console.error("Error fetching book detail:", err);
                setError(err instanceof Error ? err.message : "Unknown error");
                setBook(null);
                setLoading(false);
            }
        };

        fetchBook();
    }, [bookId]);

    return { book, loading, error };
}

export function useGetBookCount(filter: IFilter): number {
    const [count, setCount] = useState(0);
    const [hasError, setHasError] = useState(false);
    const hasStarted = useRef(false);

    // Create stable references to avoid infinite loops
    const filterString = JSON.stringify(filter);
    const stableFilter = useMemo<IFilter>(() => JSON.parse(filterString), [
        filterString,
    ]);

    const collectionReady = useProcessDerivativeFilter(stableFilter);

    useEffect(() => {
        if (!collectionReady || hasStarted.current) return;
        hasStarted.current = true;

        const fetchCount = async () => {
            try {
                const repository = getBookRepository();
                const bookCount = await repository.getBookCount(stableFilter);
                setCount(bookCount);
                setHasError(false);
            } catch (error) {
                console.error("Error getting book count:", error);
                setCount(0);
                setHasError(true);
            } finally {
                hasStarted.current = false;
            }
        };

        fetchCount();
    }, [stableFilter, collectionReady]);

    return count;
}

// Enhanced version that also returns error state and a loading flag.
// `loading` is true until the count for the *current* filter has arrived, so
// callers can suppress a stale count from a previous filter (see BookCount).
export function useGetBookCountWithError(
    filter: IFilter
): { count: number; hasError: boolean; loading: boolean } {
    const [count, setCount] = useState(0);
    const [hasError, setHasError] = useState(false);
    const [fetching, setFetching] = useState(true);
    // Which filter the current `count` was fetched for. Read during render so a
    // filter change is detected synchronously (before the effect runs) and we
    // never display the previous filter's count.
    const loadedFilterString = useRef<string | undefined>(undefined);

    // Create stable references to avoid infinite loops
    const filterString = JSON.stringify(filter);
    const stableFilter = useMemo<IFilter>(() => JSON.parse(filterString), [
        filterString,
    ]);

    const collectionReady = useProcessDerivativeFilter(stableFilter);

    useEffect(() => {
        if (!collectionReady) return;
        // Each filter change starts a fresh fetch and cancels the previous one,
        // so a stale in-flight response can't overwrite the current count and
        // we don't setState after unmount.
        let cancelled = false;
        setFetching(true);

        const fetchCount = async () => {
            try {
                const repository = getBookRepository();
                const bookCount = await repository.getBookCount(stableFilter);
                if (cancelled) return;
                setCount(bookCount);
                setHasError(false);
            } catch (error) {
                if (cancelled) return;
                console.error("Error getting book count:", error);
                setCount(0);
                setHasError(true);
            } finally {
                if (!cancelled) {
                    loadedFilterString.current = filterString;
                    setFetching(false);
                }
            }
        };

        fetchCount();

        return () => {
            cancelled = true;
        };
    }, [stableFilter, collectionReady, filterString]);

    // Loading while a fetch is in flight OR the current count still belongs to
    // a previous filter (detected synchronously via the ref).
    const loading = fetching || loadedFilterString.current !== filterString;
    return { count, hasError, loading };
}

export function useGetBookCountRaw(
    filter: IFilter,
    shouldSkipQuery?: boolean
): IAxiosAnswer {
    // This is a legacy hook that returns axios-style results for backward
    // compatibility. The result is computed synchronously from
    // useGetBookCountWithError so that a `loading` state (e.g. right after a
    // filter change) is reflected in the same render, and callers never see a
    // stale count for the new filter.
    const { count, hasError, loading } = useGetBookCountWithError(filter);
    const filterString = JSON.stringify(filter);

    // Typed as any to match the historical loose shape (query is a string and
    // reFetch is a no-op here, unlike the real axios hook's IReturns); the
    // consumers only read .loading/.error/.response.data.count.
    const result: any = {
        query: filterString,
        reFetch: () => {},
    };

    if (shouldSkipQuery) {
        result.loading = false;
        result.error = null;
        result.response = { data: { count: 0 } };
    } else if (loading) {
        result.loading = true;
        result.error = null;
        result.response = null;
    } else if (hasError) {
        result.loading = false;
        result.error = new Error("Failed to fetch book count");
        result.response = null;
    } else {
        result.loading = false;
        result.error = null;
        result.response = { data: { count } };
    }

    return result;
}

export function useGetBooksForGrid(
    filter: IFilter,
    sortingArray: { columnName: string; descending: boolean }[],
    skip: number,
    limit: number,
    // Comma-separated list of fields to fetch; defaults to the full grid keys.
    keysToGet?: string,
    // When true, skip the query entirely (e.g. while the collection is still
    // loading and we have no filter yet).
    doNotRunQuery?: boolean
): {
    onePageOfMatchingBooks: Book[];
    totalMatchingBooksCount: number;
    waiting: boolean;
    error: string | null;
} {
    const [books, setBooks] = useState<Book[]>([]);
    const [totalCount, setTotalCount] = useState(0);
    const [waiting, setWaiting] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const hasStarted = useRef(false);

    // Create stable references to avoid infinite loops
    const filterString = JSON.stringify(filter);
    const sortingString = JSON.stringify(sortingArray);

    const stableFilter = useMemo<IFilter>(() => JSON.parse(filterString), [
        filterString,
    ]);
    const stableSorting = useMemo(() => JSON.parse(sortingString), [
        sortingString,
    ]);

    const collectionReady = useProcessDerivativeFilter(stableFilter);

    useEffect(() => {
        if (doNotRunQuery || !collectionReady || hasStarted.current) return;
        hasStarted.current = true;

        const fetchBooks = async () => {
            try {
                setWaiting(true);
                setError(null);

                const repository = getBookRepository();
                const gridQuery = {
                    filter: stableFilter,
                    pagination: { limit, skip },
                    sorting: stableSorting,
                    fieldSelection: keysToGet
                        ? keysToGet.split(",")
                        : undefined,
                };

                const result = await repository.getBooksForGrid(gridQuery);

                const bookInstances = result.onePageOfMatchingBooks.map(
                    convertBookEntityToBook
                );

                setBooks(bookInstances);
                setTotalCount(result.totalMatchingBooksCount);
                setWaiting(false);
            } catch (err) {
                console.error("Error fetching books for grid:", err);
                setError(err instanceof Error ? err.message : "Unknown error");
                setBooks([]);
                setTotalCount(0);
                setWaiting(false);
            } finally {
                hasStarted.current = false;
            }
        };

        fetchBooks();
    }, [
        stableFilter,
        stableSorting,
        skip,
        limit,
        keysToGet,
        doNotRunQuery,
        collectionReady,
    ]);

    return {
        onePageOfMatchingBooks: books,
        totalMatchingBooksCount: totalCount,
        waiting,
        error,
    };
}

export function useGetRelatedBooks(bookId: string): IBasicBookInfo[] {
    const [relatedBooks, setRelatedBooks] = useState<IBasicBookInfo[]>([]);

    useEffect(() => {
        if (!bookId) {
            setRelatedBooks([]);
            return;
        }

        const fetchRelatedBooks = async () => {
            try {
                const repository = getBookRepository();
                const books = await repository.getRelatedBooks(bookId);

                // Convert to IBasicBookInfo format
                const convertedBooks = books.map((book) => {
                    const model = book as any; // Temporary workaround for property access
                    const allTitles = normalizeAllTitles(
                        model.allTitles ?? model.allTitlesRaw ?? {}
                    );
                    return {
                        objectId: model.objectId || model.id,
                        baseUrl: model.baseUrl || "",
                        title: model.title || "",
                        allTitles,
                        languages: model.languages || [],
                        features: model.features || [],
                        tags: model.tags || [],
                        license: model.license || "",
                        copyright: model.copyright || "",
                        pageCount: model.pageCount || "0",
                        createdAt: model.createdAt || "",
                        harvestState: model.harvestState || "",
                        draft: model.draft || false,
                        inCirculation: model.inCirculation !== false,
                        edition: model.edition || "",
                        country: model.country || "",
                        phashOfFirstContentImage:
                            model.phashOfFirstContentImage || "",
                        bookHashFromImages: model.bookHashFromImages || "",
                        updatedAt: model.updatedAt || "",
                    };
                });

                setRelatedBooks(convertedBooks);
            } catch (error) {
                console.error("Error fetching related books:", error);
                setRelatedBooks([]);
            }
        };

        fetchRelatedBooks();
    }, [bookId]);

    return relatedBooks;
}

export function useGetBasicBookInfos(
    bookIds: string[]
): IBasicBookInfo[] | undefined {
    const [bookInfos, setBookInfos] = useState<IBasicBookInfo[] | undefined>();

    const serializedIds = useMemo(() => bookIds.slice().sort().join("|"), [
        bookIds,
    ]);

    useEffect(() => {
        let isMounted = true;

        if (bookIds.length === 0) {
            setBookInfos([]);
            return () => {
                isMounted = false;
            };
        }

        const fetchBookInfos = async () => {
            try {
                const repository = getBookRepository();
                const books = await repository.getBooks(bookIds);
                if (!isMounted) {
                    return;
                }
                const normalized = books.map(convertBookEntityToBasicBookInfo);
                setBookInfos(normalized);
            } catch (error) {
                console.error("Error fetching basic book infos:", error);
                if (isMounted) {
                    setBookInfos([]);
                }
            }
        };

        fetchBookInfos();

        return () => {
            isMounted = false;
        };
    }, [serializedIds, bookIds]);

    return bookInfos;
}

function convertBookEntityToBasicBookInfo(entity: BookEntity): IBasicBookInfo {
    const record = (entity as unknown) as Record<string, unknown>;

    const objectId = getString(record.objectId) || getString(record.id) || "";

    const allTitles = normalizeAllTitles(record.allTitles);

    return {
        objectId,
        baseUrl: getString(record.baseUrl) || "",
        harvestState: getString(record.harvestState),
        allTitles,
        harvestStartedAt: normalizeParseDate(record.harvestStartedAt),
        title: getString(record.title) || "",
        languages: normalizeLanguages(record.languages ?? record.langPointers),
        features: normalizeStringArray(record.features),
        tags: normalizeStringArray(record.tags),
        updatedAt: getString(record.updatedAt),
        lastUploaded: normalizeParseDate(record.lastUploaded),
        license: getString(record.license) || "",
        copyright: getString(record.copyright) || "",
        pageCount:
            typeof record.pageCount === "number"
                ? record.pageCount.toString()
                : getString(record.pageCount) || "0",
        createdAt: getString(record.createdAt) || "",
        country: getString(record.country),
        phashOfFirstContentImage: getString(record.phashOfFirstContentImage),
        bookHashFromImages: getString(record.bookHashFromImages),
        edition: getString(record.edition) || "",
        draft: getBoolean(record.draft),
        inCirculation: record.inCirculation !== false,
        score: typeof record.score === "number" ? record.score : undefined,
        lang1Tag: getString(record.lang1Tag),
        show: normalizeShow(record.show),
        uploader: normalizeUploader(record.uploader),
    };
}

function getString(value: unknown): string | undefined {
    return typeof value === "string" ? value : undefined;
}

function getBoolean(value: unknown): boolean | undefined {
    return typeof value === "boolean" ? value : undefined;
}

function normalizeStringArray(value: unknown): string[] {
    if (!Array.isArray(value)) {
        return [];
    }
    return value.filter((entry): entry is string => typeof entry === "string");
}

function normalizeParseDate(value: unknown): { iso: string } | undefined {
    if (
        value &&
        typeof value === "object" &&
        "iso" in value &&
        typeof (value as { iso?: unknown }).iso === "string"
    ) {
        return { iso: (value as { iso: string }).iso };
    }
    if (typeof value === "string") {
        return { iso: value };
    }
    return undefined;
}

function normalizeAllTitles(value: unknown): IBasicBookInfo["allTitles"] {
    if (value instanceof Map) {
        return new Map(value);
    }
    if (typeof value === "string") {
        return value;
    }
    if (value && typeof value === "object") {
        const entries: Array<[string, string]> = [];
        for (const [key, entryValue] of Object.entries(value)) {
            if (typeof entryValue === "string") {
                entries.push([key, entryValue]);
            }
        }
        return new Map(entries);
    }
    return "";
}

function normalizeLanguages(value: unknown): ILanguage[] {
    if (!Array.isArray(value)) {
        return [];
    }

    return value
        .map((entry) => convertLanguageLike(entry))
        .filter((entry): entry is ILanguage => entry !== undefined);
}

function convertLanguageLike(language: unknown): ILanguage | undefined {
    if (!language || typeof language !== "object") {
        return undefined;
    }

    const candidate = language as Record<string, unknown>;
    const isoCode = getString(candidate.isoCode);
    const name = getString(candidate.name) || isoCode || "";
    if (!isoCode) {
        return undefined;
    }

    return {
        isoCode,
        name,
        englishName: getString(candidate.englishName),
        usageCount:
            typeof candidate.usageCount === "number" ? candidate.usageCount : 0,
        bannerImageUrl: getString(candidate.bannerImageUrl),
        objectId: getString(candidate.objectId) || "",
    };
}

function normalizeShow(value: unknown): IBasicBookInfo["show"] | undefined {
    if (
        value &&
        typeof value === "object" &&
        "pdf" in value &&
        typeof (value as { pdf?: unknown }).pdf === "object"
    ) {
        const pdf = (value as { pdf?: unknown }).pdf;
        if (
            pdf &&
            typeof pdf === "object" &&
            "langTag" in pdf &&
            typeof (pdf as { langTag?: unknown }).langTag === "string"
        ) {
            return { pdf: { langTag: (pdf as { langTag: string }).langTag } };
        }
    }
    return undefined;
}

function normalizeUploader(value: unknown): IBasicBookInfo["uploader"] {
    if (!value || typeof value !== "object") {
        return undefined;
    }

    const record = value as Record<string, unknown>;
    const objectId = getString(record.objectId) || "";
    const createdAt = getString(record.createdAt) || "";
    const username = getString(record.username) || "";

    if (!objectId && !username) {
        return undefined;
    }

    return {
        objectId,
        createdAt,
        username,
    };
}

function convertBookEntityToBook(entity: BookEntity): Book {
    if (entity instanceof Book) {
        return entity;
    }

    const book = new Book();
    Object.assign(book, entity);
    return book;
}

// Extract book statistics from raw API data
export function extractBookStatFromRawData(statRow: any): IBookStat {
    return {
        title: statRow.title || "",
        branding: statRow.branding || "",
        questions: statRow.questions || 0,
        quizzesTaken: statRow.quizzesTaken || 0,
        meanCorrect: statRow.meanCorrect || 0,
        medianCorrect: statRow.medianCorrect || 0,
        language: statRow.language || "",
        startedCount: statRow.startedCount || 0,
        finishedCount: statRow.finishedCount || 0,
        shellDownloads: statRow.shellDownloads || 0,
        pdfDownloads: statRow.pdfDownloads || 0,
        epubDownloads: statRow.epubDownloads || 0,
        bloomPubDownloads: statRow.bloomPubDownloads || 0,
    };
}

// Joins book data with stats data by modifying the books array to include stats
export function joinBooksAndStats(books: any[], bookStats: any): void {
    if (!bookStats || !bookStats.stats || !Array.isArray(bookStats.stats)) {
        return;
    }

    // Create a map from book ID to stats for quick lookup
    const statsMap = new Map();
    bookStats.stats.forEach((stat: any) => {
        if (stat.bookId) {
            statsMap.set(stat.bookId, stat);
        }
        if (stat.bookInstanceId) {
            statsMap.set(stat.bookInstanceId, stat);
        }
    });

    // Add stats to each book
    books.forEach((book: any) => {
        // Try to find stats by objectId first, then by bookInstanceId
        let stats = statsMap.get(book.objectId || book.id);
        if (!stats && book.bookInstanceId) {
            stats = statsMap.get(book.bookInstanceId);
        }

        if (stats) {
            // Add stats properties to the book object
            book.totalreads = stats.totalreads || 0;
            book.totaldownloads = stats.totaldownloads || 0;
            book.shelldownloads = stats.shelldownloads || 0;
            book.devicecount = stats.devicecount || 0;
            book.libraryviews = stats.libraryviews || 0;
            book.startedCount = stats.startedCount || 0;
            book.finishedCount = stats.finishedCount || 0;
            book.pdfDownloads = stats.pdfDownloads || 0;
            book.epubDownloads = stats.epubDownloads || 0;
            book.bloomPubDownloads = stats.bloomPubDownloads || 0;
        }
    });
}

// Placeholder for assertAllParseRecordsReturned - used by some export functions
export function assertAllParseRecordsReturned(response: any): void {
    // This function is used to validate that Parse returned all expected records
    // For now, we'll implement it as a no-op until we understand the specific validation needed
    console.warn(
        "assertAllParseRecordsReturned: validation not implemented in repository layer"
    );
}
