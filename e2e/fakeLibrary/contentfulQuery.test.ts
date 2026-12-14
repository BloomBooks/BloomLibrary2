import {
    ContentfulQueryError,
    runContentfulEntriesQuery,
} from "./contentfulQuery";
import { buildContentfulSpace, fakeCollection } from "./data";

// The fake library's Contentful: queries of the entries endpoint, as the site sends them.

function query(params: Record<string, string>) {
    const space = buildContentfulSpace({
        collections: [
            fakeCollection({
                urlKey: "one",
                label: "One",
                layout: "by-language",
                filter: { tag: "bookshelf:one" },
            }),
            fakeCollection({ urlKey: "two", layout: "all-books" }),
        ],
    });
    return runContentfulEntriesQuery(space, new URLSearchParams(params));
}

describe("the fake Contentful", () => {
    it("finds the collections that fields.urlKey[in] names, and includes the entries they link to", () => {
        const answer = query({
            content_type: "collection",
            include: "10",
            "fields.urlKey[in]": "one,-",
            select:
                "fields.urlKey,fields.label,fields.layout,fields.filter,sys.contentType,sys.id,sys.type",
        });
        expect(answer.total).toBe(1);
        const [entry] = answer.items;
        expect(entry.fields).toEqual({
            urlKey: "one",
            label: "One",
            layout: {
                sys: {
                    type: "Link",
                    linkType: "Entry",
                    id: "fake-layout-by-language",
                },
            },
            filter: { tag: "bookshelf:one" },
        });
        // select keeps only the sys properties that it names.
        expect(Object.keys(entry.sys).sort()).toEqual([
            "contentType",
            "id",
            "type",
        ]);
        expect(answer.includes?.Entry?.map((e) => e.fields)).toEqual([
            { name: "by-language" },
        ]);
    });

    it("finds an entry by sys.id, in the locale asked for", () => {
        const answer = query({
            content_type: "pageBanner",
            "sys.id": "Qm03fkNd1PWGX3KGxaZ2v",
            locale: "fr",
        });
        expect(answer.items.map((e) => e.fields.title)).toEqual([
            "[Default Banner]",
        ]);
        expect(answer.items[0].sys.locale).toBe("fr");
        expect(answer.includes).toBeUndefined();
    });

    it("finds nothing for a collection that is not there", () => {
        expect(
            query({
                content_type: "collection",
                "fields.urlKey[in]": "three,-",
            }).items
        ).toEqual([]);
    });

    it("refuses a query parameter that it does not support, and names it", () => {
        expect(() =>
            query({ content_type: "collection", order: "fields.label" })
        ).toThrow(
            new ContentfulQueryError(
                'The fake Contentful does not support the query parameter "order".'
            )
        );
    });
});
