import UseAxios from "axios-hooks";
import * as Sentry from "@sentry/browser";
import { useMemo } from "react";
import { AxiosError } from "axios";
import { setUserInterfaceTag } from "../model/Language";
import { isServerError } from "../connection/ReportServerErrors";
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
    const isEnglish = userInterfaceLanguageTag === "en";

    const translations: IStringMap = {};
    let stillLoading = false;
    for (const filename of l10nStringsFileNames) {
        const url = `/translations/${userInterfaceLanguageTag}/BloomLibrary.org/${encodeURIComponent(
            filename
        )}`;
        // NOTE that we're using a different "UseAxios" here; this one has this `manual` option we need
        // in order to skip trying to download English without violating the rule of hooks.
        const [{ response, error, loading }] = UseAxios(
            { url, method: "GET" },
            {
                manual: isEnglish, // true means don't actually do the query (but still be rule-of-hooks compatible)
                // A response from useAxios's cache has no config, so the check below could never
                // match it, and it would leave the previous language's error in place.
                useCache: false,
            }
        );
        // Until the new request starts, useAxios still holds the previous language's response or
        // error. Only what came back for this url counts.
        const failed = error?.config?.url === url;
        const answered = failed || response?.config?.url === url;
        if (loading || !answered) {
            stillLoading = true;
        } else if (failed) {
            // This file's strings stay in English; the other files' strings are still used.
            reportFailedFile(url, error);
        } else {
            Object.assign(
                translations,
                getStringsFromTranslationFile(response?.data)
            );
        }
    }

    if (isEnglish) {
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

    if (stillLoading) {
        return {
            closestLanguage: userInterfaceLanguageTag,
            stringsForThisLanguage: undefined,
        };
    }
    static_translationsToCurrentLanguage = translations;
    return {
        closestLanguage: userInterfaceLanguageTag,
        stringsForThisLanguage: translations,
    };
}

const reportedFailures = new Set<string>();

// A server error (5xx) has already gone to Sentry from ReportServerErrors.
function reportFailedFile(url: string, error: AxiosError) {
    if (reportedFailures.has(url)) return;
    reportedFailures.add(url);
    const status = error.response?.status;
    if (status === 404) {
        console.warn(`Could not find the localization file ${url}.`);
        return;
    }
    console.error(error);
    if (!isServerError(error)) Sentry.captureException(error);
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
