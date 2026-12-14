import { IFilter, parseBooleanOptions } from "../IFilter";
import {
    IBanner,
    IMedia,
    ICollection,
    IEmbedSettings,
    BookOrderingScheme,
} from "./ContentInterfaces";

/* The aim is to keep knowledge of Contentful limited to this file, to the extent
that we think it is worth it. Meanwhile, rest of the code can use generic structures.
This makes the rest of the code a bit simpler to understand, type-safe, and cheaper
to change to a different system in the future. */

export function convertContentfulBannerToIBanner(fields: any): IBanner {
    const b: IBanner = { ...fields };
    b.backgroundImage = convertContentfulMediaToIMedia(fields.backgroundImage);
    b.logo = convertContentfulMediaToIMedia(fields.logo);
    return b;
}

export function convertContentfulCollectionToICollection(
    item: any
): ICollection {
    let bannerId = item.fields.banner?.sys?.id;
    if (!bannerId) {
        if (item.fields.urlKey.startsWith("language:")) {
            bannerId = "7v95c68TL9uJBe4pP5KTN0"; // also in makeLanguageCollection
        } else if (item.fields.urlKey.startsWith("topic:")) {
            bannerId = "7E1IHa5mYvLLSToJYh5vfW"; // also in makeTopicCollection
        } else {
            bannerId = "Qm03fkNd1PWGX3KGxaZ2v";
        }
    }
    const icon = convertContentfulMediaToIMedia(
        item.fields?.iconForCardAndDefaultBanner
    );
    const sponsorshipImage = convertContentfulMediaToIMedia(
        item.fields?.sponsorshipImage
    );
    // Internally, we need tags to be named "otherTags" in the filter.
    // This is awkward as an external API name from contentful. So let's just allow "tag",
    // which matches the name on this field in the UI we present to the librarian & staff.
    // Here we rename "tag" to "otherTags"
    if (item.fields.filter?.tag) {
        item.fields.filter.otherTags = item.fields.filter.tag;
        delete item.fields.filter.tag;
    }
    const { filter, excludeLanguageRows } = takeExcludeLanguageRowsOutOfFilter(
        item.fields.filter
    );

    const result: ICollection = {
        contentfulId: item.sys.id as string,
        urlKey: item.fields.urlKey as string,
        // By the time we get to displaying a page from this collection, this will be either the localized label or a template based on it
        title: "",
        //  We could eventually make this a field in Contentful. It's just for google and other search engines.
        metaDescription: `Free books from our ${item.fields.label} collection.`,
        label: item.fields.label,
        richTextLabel: item.fields.richTextLabel,
        description: item.fields.description,
        urlForBloomPubBundle: item.fields.urlForBloomPubBundle,
        urlForBloomSourceBundle: item.fields.urlForBloomSourceBundle,
        urlForAlphaTiles: item.fields.urlForAlphaTiles,
        filter,
        excludeLanguageRows,
        statisticsQuerySpec: item.fields.statisticsQuerySpec,
        iconForCardAndDefaultBanner: icon,
        sponsorshipImage: sponsorshipImage,
        hideLabelOnCardAndDefaultBanner:
            item.fields.hideLabelOnCardAndDefaultBanner,
        kind: item.fields.kind,
        childCollections: getSubCollections(item.fields.childCollections),
        bannerId,
        layout: item.fields.layout?.fields?.name || "by-topic",
        rawLayout: item.fields.layout?.fields?.name,
        rows: item.fields.rows,
        orderingScheme: item.fields.bookSortOrder,
        type: item.fields.urlKey.startsWith("http")
            ? "link"
            : item.sys.contentType.sys.id,
        expandChildCollectionRows: item.fields.expandChildCollectionRows,
        showBookCountInRowDisplay: item.fields.showBookCountInRowDisplay,
        country: item.fields.country,
    };

    // Strip out sort orders that this version does not understand, returning the collection to default ordering,
    // so that future versions can be tested on alpha more easily. This won't help if we already had a non-default
    // ordering and are testing with a new one. In that case, we'll have to stick with "preview" or just test
    // the new ordering on other collections. But at least the worst that can happen is that we lose the special
    // ordering instead of crashing.
    if (
        result.orderingScheme &&
        !Object.values(BookOrderingScheme).includes(result.orderingScheme)
    )
        result.orderingScheme = undefined;

    if (item.fields.filter && item.fields.filter.rebrand !== undefined) {
        // having an item.fields.filter does mean there is a result.filter but TS can't tell, hence the "!"
        result.filter!.rebrand = parseBooleanOptions(
            item.fields.filter.rebrand
        );
    }
    if (!result.filter && item.fields.useSimpleBookshelfFilter) {
        // many collections just need to bring in all the books that Bloom uploading process has given the tag "bookshelf: blah",
        // when the Bloom Collection settings have pointed to that bookshelf. Without this default, we have to add an explicit
        // filter for each of these in the Contentful collection record.
        result.filter = { otherTags: "bookshelf:" + result.urlKey };
    }
    return result;
}

// Editors can name languages to leave out of a by-language layout's rows as an
// "excludeLanguageRows" array in the collection's filter JSON, so that no change to the
// collection content type is needed. That key chooses which rows to show, not which books to
// find, and constructParseBookQuery() copies every key of the filter into the Parse query, so it
// has to come out of the filter here. The Contentful item is left unchanged.
function takeExcludeLanguageRowsOutOfFilter(
    contentfulFilter: any
): { filter?: IFilter; excludeLanguageRows?: string[] } {
    if (!contentfulFilter || !("excludeLanguageRows" in contentfulFilter)) {
        return { filter: contentfulFilter };
    }
    const { excludeLanguageRows, ...filter } = contentfulFilter;
    const languageTags = Array.isArray(excludeLanguageRows)
        ? excludeLanguageRows
        : undefined;
    if (!languageTags) {
        console.error(
            `The collection filter's excludeLanguageRows should be an array of language tags, such as ["en","pt"], but it is ${JSON.stringify(
                excludeLanguageRows
            )}.`
        );
    }
    return {
        // A filter with no keys left would match every book in the library, so treat it as no
        // filter, which lets useSimpleBookshelfFilter supply one.
        filter: Object.keys(filter).length ? filter : undefined,
        excludeLanguageRows: languageTags,
    };
}

interface IContentfulMedia {
    fields: {
        title: string; // localized will be something like this: { [key: string]: string };
        description: string; // localized will be something like this: { [key: string]: string };
        file: {
            //[key: string]: {
            // localized will be something like this: { [key: string]: {... file fields}
            fileName: string;
            contentType: string;
            upload?: string;
            url?: string;
            //};
        };
    };
}
export function convertContentfulMediaToIMedia(
    media: IContentfulMedia
): IMedia | undefined {
    if (!media) return undefined;
    const a: IMedia = { url: "", credits: "", altText: "" };

    if (media?.fields?.description) {
        const parts = (media.fields.description as string).split("Credits:");
        a.credits = (parts[1] ?? "").trim();
        a.altText = parts[0].trim();
    }
    a.url = media.fields.file.url || "";
    return a;
}
interface IContentfulEmbeddingSettings {
    fields: {
        urlKey: string; // localized will be something like this: { [key: string]: string };
        enabled: boolean;
        //domain: string;
        collection: { fields: { urlKey: string } };
    };
}
export function convertContentfulEmbeddingSettingsToIEmbedSettings(
    settings: IContentfulEmbeddingSettings
): IEmbedSettings {
    return {
        urlKey: settings.fields.urlKey || "",
        enabled: settings.fields.enabled || false,
        collectionUrlKey: settings.fields.collection.fields.urlKey,
    };
}

function getSubCollections(childCollections: any[]): ICollection[] {
    if (!childCollections) {
        return [];
    }
    // The final map here is a kludge to convince typescript that filtering out
    // the undefined elements yields a collection without any undefineds.
    return (
        childCollections
            .map((x: any) => {
                // if a collection is linked to but isn't "published" yet (or has been unpublished)
                // then it doesn't have a fields property. Just skip it.
                return x && x.fields
                    ? convertContentfulCollectionToICollection(x)
                    : undefined;
            })
            .filter((y) => y)
            //.filter((y) => y)
            .map((z) => z!)
    );
}
