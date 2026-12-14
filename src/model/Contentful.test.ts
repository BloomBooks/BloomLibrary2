import { convertContentfulCollectionToICollection } from "./Contentful";
import { constructParseBookQuery } from "../connection/LibraryQueryHooks";

const contentfulCollection = (filter: object | undefined, extra = {}) => ({
    sys: { id: "abc", contentType: { sys: { id: "collection" } } },
    fields: {
        urlKey: "LZB-OtherSouthAfricanBooks",
        label: "More African Language Books",
        filter,
        ...extra,
    },
});

// BL-17482
it("excludeLanguageRows in a collection's filter JSON sets the collection's excluded rows and never reaches the Parse query", () => {
    const item = contentfulCollection({
        tag: "bookshelf:Little Zebra",
        excludeLanguageRows: ["en", "pt"],
    });

    const collection = convertContentfulCollectionToICollection(item);

    expect(collection.excludeLanguageRows).toEqual(["en", "pt"]);
    expect(collection.filter).toEqual({ otherTags: "bookshelf:Little Zebra" });
    const query: any = constructParseBookQuery({}, collection.filter!, []);
    expect(JSON.stringify(query)).not.toContain("excludeLanguageRows");
    expect(query.where.tags).toBeDefined();
});

it("converting the same Contentful item twice keeps its excludeLanguageRows", () => {
    const item = contentfulCollection({
        otherTags: "bookshelf:Little Zebra",
        excludeLanguageRows: ["en"],
    });
    convertContentfulCollectionToICollection(item);
    expect(
        convertContentfulCollectionToICollection(item).excludeLanguageRows
    ).toEqual(["en"]);
});

it("a filter holding only excludeLanguageRows leaves the collection to its bookshelf filter, not to every book in the library", () => {
    const collection = convertContentfulCollectionToICollection(
        contentfulCollection(
            { excludeLanguageRows: ["en"] },
            { useSimpleBookshelfFilter: true }
        )
    );
    expect(collection.filter).toEqual({
        otherTags: "bookshelf:LZB-OtherSouthAfricanBooks",
    });
});
