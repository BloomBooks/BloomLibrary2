import UseAxios from "axios-hooks";
import { useMemo } from "react";
import { setUserInterfaceTag } from "../model/Language";
import l10nStringsFileNames from "./crowdin-file-names.json";
import englishCodeStrings from "../translations/BloomLibrary.org/Code Strings.json";
import englishStatsStrings from "../translations/BloomLibrary.org/Stats Strings.json";
import englishTopicsAndFeaturesStrings from "../translations/BloomLibrary.org/Topics And Features.json";

export interface IStringMap {
    [id: string]: string;
}

let static_translationsToCurrentLanguage: IStringMap = {};

// This is an alternative to doing `const l10=useIntl(); l10.formatMessage()`,
// for places where we are not in react component and so can't use that hook. It
// bypasses the React-Intl, which is fine because we aren't really using that as
// anything but a glorified lookup table; we aren't yet using its pluralizing
// and other functions. If we did need those, there are other libraries that can
// provide those functions to us.
export function getTranslation(id: string, defaultMessage: string) {
    return static_translationsToCurrentLanguage[id] || defaultMessage;
}

interface ILocalizations {
    closestLanguage: string;
    stringsForThisLanguage: IStringMap | undefined;
}

// What the request for one translation file has come to so far, as useAxios reports it.
interface ITranslationFileRequest {
    loading: boolean;
    // The response body, if the request succeeded.
    data?: unknown;
}

export function useGetLocalizations(
    // explicitLanguageSetting is a language that the user has selected with our
    // UI (not the browser's). If it is undefined  (this would be the normal
    // case) or if we can't provide it for some reason we'll go and look at
    // their browser languages.
    explicitLanguageSetting: string // BCP 47
): ILocalizations {
    const userInterfaceLanguageTag = useMemo<string>(() => {
        return chooseLanguageWeAreGoingToAskFor(
            explicitLanguageSetting || "en"
        );
    }, [explicitLanguageSetting]);

    setUserInterfaceTag(userInterfaceLanguageTag);

    const requests: ITranslationFileRequest[] = [];
    for (const filename of l10nStringsFileNames) {
        // NOTE that we're using a different "UseAxios" here; this one has this `manual` option we need
        // in order to skip trying to download English without violating the rule of hooks.
        const [{ response, error, loading }] = UseAxios(
            {
                url: `/translations/${userInterfaceLanguageTag}/BloomLibrary.org/${encodeURIComponent(
                    filename
                )}`,
                method: "GET",
            },
            {
                manual: userInterfaceLanguageTag === "en", // true means don't actually do the query (but still be rule-of-hooks compatible)
            }
        );
        // A failed request leaves this file without data, so its strings stay in English; a server
        // error (5xx) has already gone to Sentry from ReportServerErrors. useAxios keeps the last
        // good response when a later request fails, which after a language change is the previous
        // language's file, so the response counts only when there is no error.
        requests.push({ loading, data: error ? undefined : response?.data });
    }

    if (userInterfaceLanguageTag === "en") {
        static_translationsToCurrentLanguage = {};
        return {
            closestLanguage: userInterfaceLanguageTag,
            // Note, the system works perfectly well if we just set this to {}.
            // When we're using localhost, we go ahead and load the strings only
            // so that we can detect strings that have not been placed in these
            // files by a developer yet and print out an error on the console.
            stringsForThisLanguage:
                window.location.hostname === "localhost"
                    ? {
                          ...getJsonLocalizations(englishCodeStrings),
                          ...getJsonLocalizations(englishStatsStrings),
                          ...getJsonLocalizations(
                              englishTopicsAndFeaturesStrings
                          ),
                      }
                    : {},
        };
    }

    const translations = combineTranslationFiles(requests);
    if (translations) {
        static_translationsToCurrentLanguage = translations;
    }
    return {
        closestLanguage: userInterfaceLanguageTag,
        stringsForThisLanguage: translations,
    };
}

// The strings of all the translation files, or undefined while any is still loading. A file
// that is missing or that failed to load adds no strings, so those stay in English; the
// other files' strings are still used.
function combineTranslationFiles(
    requests: ITranslationFileRequest[]
): IStringMap | undefined {
    if (requests.some((r) => r.loading)) return undefined;
    return Object.assign(
        {},
        ...requests.map((r) => getStringsFromTranslationFile(r.data))
    );
}

// Crowdin gives us no file for a language that has nothing approved in it (crowdin.yml), and
// the site then answers the request for it not with a 404 but with a redirect to its home page
// (a dev server answers with index.html). So a body that is not a JSON object means this file
// has no translations.
export function getStringsFromTranslationFile(data: unknown): IStringMap {
    if (!data || typeof data !== "object" || Array.isArray(data)) return {};
    return getJsonLocalizations(data);
}

// Here we are transforming "Chrome JSON" format into the key:value format
// expected by our L10n framework Note that if we did this in crowdin-sync
// instead, we could avoid the cost of transporting any descriptions, which are
// unused at runtime.
function getJsonLocalizations(json: any): IStringMap {
    const translations: IStringMap = {};
    Object.keys(json).forEach((k) => {
        translations[k] = json[k].message;
    });
    return translations;
}

function chooseLanguageWeAreGoingToAskFor(
    preferredLanguageTag: string
): string {
    // Previously, when Crowdin was sometimes providing region codes as part of the
    // language tags, this logic was much more complex. Now that we are asking the CLI
    // to give us only the language subtag, we can simplify to this:

    return preferredLanguageTag.split("-")[0];
}

// // this is BCP 47
// // Enhance: the browser actually provides an ordered list of preferences. So then
// // someone who would like Portuguese but can settle for Spanish could get that.
// export function getListOfPreferredLanguages(): readonly string[] {
//     return navigator.languages && navigator.languages.length
//         ? navigator.languages
//         : [navigator.language] ?? ["en"];
// }
