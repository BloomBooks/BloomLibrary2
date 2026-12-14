import { groupBooksByLanguage, languagesWithRows } from "./ByLanguageGroups";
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
it("an excluded language gets no row, and its bilingual books stay under their other language", () => {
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

    const shown = languagesWithRows(allLanguages, rows, ["en", "pt"]);

    expect(shown.map((l) => l.isoCode)).toEqual(["xh", "ts"]);
    expect(rows.get("xh")!.map((b) => b.title)).toEqual(["Xhosa and English"]);
    expect(rows.get("ts")!.map((b) => b.title)).toEqual([
        "Tsonga and Portuguese",
    ]);
    // A book whose only language is excluded is not on the page; that is the editor's choice.
    const titlesOnPage = shown.flatMap((l) =>
        rows.get(l.isoCode)!.map((b) => b.title)
    );
    expect(titlesOnPage).not.toContain("English only");
});

it("with no languages excluded, each language that has books gets a row", () => {
    const rows = groupBooksByLanguage([
        book("Xhosa and English", [xhosa, english]),
    ]);
    expect(
        languagesWithRows(allLanguages, rows).map((l) => l.isoCode)
    ).toEqual(["en", "xh"]);
});
