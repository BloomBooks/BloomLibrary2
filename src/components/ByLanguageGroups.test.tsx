import React from "react";
import ReactDOM from "react-dom";
import { act } from "react-dom/test-utils";
import { it, expect, vi } from "vitest";
import {
    groupBooksByLanguage,
    languagesWithGroups,
    useGetLanguagesWithTheseBooks,
} from "./ByLanguageGroups";
import { CachedTablesContext } from "../model/CacheProvider";
import { ICollection } from "../model/ContentInterfaces";
import { IBasicBookInfo } from "../connection/LibraryQueryHooks";
import { ILanguage } from "../model/Language";

const language = (isoCode: string, name: string): ILanguage => ({
    isoCode,
    name,
    usageCount: 1,
    objectId: isoCode,
});
const english = language("en", "English");
const portuguese = language("pt", "Portuguese");
const xhosa = language("xh", "isiXhosa");
const tsonga = language("ts", "Xitsonga");
const allLanguages = [english, portuguese, xhosa, tsonga];

const book = (title: string, languages: ILanguage[]) =>
    (({
        objectId: title,
        title,
        languages,
        features: [],
    } as unknown) as IBasicBookInfo);

// BL-17482: the Little Zebra page wanted its English and Portuguese rows gone, because its books are
// bilingual and those rows repeated books shown under their African language.
it("a language without a group gets no row, and its bilingual books stay under their other language", () => {
    const xhosaAndEnglish = book("Xhosa and English", [xhosa, english]);
    const tsongaAndPortuguese = book("Tsonga and Portuguese", [
        tsonga,
        portuguese,
    ]);
    const englishOnly = book("English only", [english]);
    const rows = groupBooksByLanguage([
        xhosaAndEnglish,
        tsongaAndPortuguese,
        englishOnly,
    ]);

    const shown = languagesWithGroups(allLanguages, rows, ["en", "pt"]);

    expect(shown.map((l) => l.isoCode)).toEqual(["xh", "ts"]);
    expect(rows.get("xh")!.map((b) => b.title)).toEqual(["Xhosa and English"]);
    expect(rows.get("ts")!.map((b) => b.title)).toEqual([
        "Tsonga and Portuguese",
    ]);
});

const lingala = language("ln", "Lingala");
const kupsapiiny = language("kpz", "Kupsapiiny");

const sameImages = { bookHashFromImages: "h1", pageCount: 8, edition: "" };
// What the collection's Parse query finds, in the tests of useGetLanguagesWithTheseBooks.
const booksFound = [
    book("Farm Animals", [english, lingala]),
    book("Our Father", [english, kupsapiiny]),
    book("English only", [english]),
    book("Lingala and Kupsapiiny", [lingala, kupsapiiny]),
    // Two records of one book: the Lingala row shows only one of them, but the Lingala card's
    // count, which comes from the query, includes both.
    { ...book("Elongi", [lingala]), objectId: "Elongi 1", ...sameImages },
    { ...book("Elongi", [lingala]), objectId: "Elongi 2", ...sameImages },
];

vi.mock("../connection/LibraryQueryHooks", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    useSearchBooks: () => ({
        waiting: false,
        books: booksFound,
        totalMatchingRecords: booksFound.length,
    }),
}));

// Renders the hook that both the by-language rows and the by-language cards use, and returns
// the languages it shows and the counts it reports for the page's "N books in M languages" line.
function renderForCollection(languagesWithoutGroups?: string[]) {
    const collection = ({
        urlKey: "LZB-OtherSouthAfricanBooks",
        filter: { otherTags: "bookshelf:LZB-OtherSouthAfricanBooks" },
        languagesWithoutGroups,
    } as unknown) as ICollection;
    let shown: string[] = [];
    let reported: { bookCount: number; langCount: number } | undefined;
    const Probe: React.FunctionComponent = () => {
        const { languagesWithTheseBooks } = useGetLanguagesWithTheseBooks(
            collection,
            (bookCount, langCount) => {
                reported = { bookCount, langCount };
            }
        );
        shown = languagesWithTheseBooks.map((l) => l.isoCode);
        return null;
    };
    const container = document.createElement("div");
    document.body.appendChild(container);
    act(() => {
        ReactDOM.render(
            <CachedTablesContext.Provider
                value={{
                    tags: [],
                    languagesByBookCount: [english, lingala, kupsapiiny],
                }}
            >
                <Probe />
            </CachedTablesContext.Provider>,
            container
        );
    });
    ReactDOM.unmountComponentAtNode(container);
    container.remove();
    return { shown, reported };
}

// BL-17482
it("a collection's languagesWithoutGroups get no group, and the page counts only the groups shown", () => {
    const { shown, reported } = renderForCollection(["en"]);
    expect(shown).toEqual(["kpz", "ln"]);
    // "English only" is in no shown group, so it is not counted. "Lingala and Kupsapiiny" is in two
    // shown groups but counts once, and both records of "Elongi" count.
    expect(reported).toEqual({ bookCount: 5, langCount: 2 });
});

it("a collection without languagesWithoutGroups shows and counts every language", () => {
    const { shown, reported } = renderForCollection(undefined);
    expect(shown).toEqual(["en", "kpz", "ln"]);
    expect(reported).toEqual({ bookCount: 6, langCount: 3 });
});
