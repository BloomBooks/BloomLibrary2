import { ParseDatabase, ParseQueryError, runParseQuery } from "./parseQuery";

// The fake library's Parse server: the queries that the site sends, answered from records in memory.

const pointer = (className: string, objectId: string) => ({
    __type: "Pointer",
    className,
    objectId,
});
const date = (iso: string) => ({ __type: "Date", iso });

function makeDb(): ParseDatabase {
    return {
        language: [
            { objectId: "en", isoCode: "en", name: "English", usageCount: 3 },
            { objectId: "fr", isoCode: "fr", name: "français", usageCount: 1 },
            { objectId: "xx", isoCode: "xx", name: "Unused" }, // no usageCount yet
            { objectId: "zz", isoCode: "zz", name: "Gone", usageCount: 0 },
        ],
        books: [
            {
                objectId: "b1",
                title: "Cat",
                tags: ["bookshelf:a", "topic:Animal Stories", "level:1"],
                features: ["talkingBook", "talkingBook:en"],
                langPointers: [pointer("language", "en")],
                inCirculation: true,
                createdAt: "2025-01-01T00:00:00.000Z",
                lastUploaded: date("2025-03-01T00:00:00.000Z"),
                pageCount: 8,
            },
            {
                objectId: "b2",
                title: "Dog",
                tags: ["bookshelf:a", "computedLevel:2"],
                features: [],
                langPointers: [
                    pointer("language", "fr"),
                    pointer("language", "en"),
                ],
                inCirculation: true,
                createdAt: "2025-01-02T00:00:00.000Z",
                lastUploaded: date("2025-02-01T00:00:00.000Z"),
                pageCount: 12,
            },
            {
                objectId: "b3",
                title: "Pictures",
                tags: ["bookshelf:b"],
                features: ["motion"],
                langPointers: [],
                inCirculation: false,
                createdAt: "2025-01-03T00:00:00.000Z",
                lastUploaded: date("2025-01-03T00:00:00.000Z"),
            },
        ],
    };
}

const ids = (answer: { results: { objectId: string }[] }) =>
    answer.results.map((r) => r.objectId);

describe("the fake Parse server", () => {
    it("finds a record whose list field holds the value, or whose field equals it", () => {
        const db = makeDb();
        expect(
            ids(runParseQuery(db, "books", { where: { tags: "bookshelf:a" } }))
        ).toEqual(["b1", "b2"]);
        expect(
            ids(runParseQuery(db, "books", { where: { title: "Dog" } }))
        ).toEqual(["b2"]);
        expect(
            ids(runParseQuery(db, "books", { where: { inCirculation: false } }))
        ).toEqual(["b3"]);
    });

    it("applies every condition of a where clause", () => {
        expect(
            ids(
                runParseQuery(makeDb(), "books", {
                    where: { tags: "bookshelf:a", features: "talkingBook" },
                })
            )
        ).toEqual(["b1"]);
    });

    it("supports $in, $nin, $all, $ne and $exists", () => {
        const db = makeDb();
        const find = (where: Record<string, unknown>) =>
            ids(runParseQuery(db, "books", { where }));
        expect(
            find({ tags: { $in: ["level:1", "computedLevel:2"] } })
        ).toEqual(["b1", "b2"]);
        expect(find({ tags: { $nin: ["level:1", "bookshelf:b"] } })).toEqual([
            "b2",
        ]);
        expect(find({ tags: { $all: ["bookshelf:a", "level:1"] } })).toEqual([
            "b1",
        ]);
        expect(find({ title: { $ne: "Cat" } })).toEqual(["b2", "b3"]);
        expect(find({ pageCount: { $exists: true } })).toEqual(["b1", "b2"]);
        expect(find({ pageCount: { $exists: false } })).toEqual(["b3"]);
    });

    it("supports a condition inside $all, as the site sends for a tag with a wildcard", () => {
        const find = (where: Record<string, unknown>) =>
            ids(runParseQuery(makeDb(), "books", { where }));
        expect(
            find({ tags: { $all: [{ $regex: "^bookshelf:" }, "level:1"] } })
        ).toEqual(["b1"]);
        expect(
            find({ tags: { $all: [{ $regex: "^nothing:" }, "level:1"] } })
        ).toEqual([]);
    });

    it("supports $regex with its options, and Parse's \\Q...\\E quoting", () => {
        const db = makeDb();
        const find = (where: Record<string, unknown>) =>
            ids(runParseQuery(db, "books", { where }));
        expect(
            find({ tags: { $regex: "topic:animal", $options: "i" } })
        ).toEqual(["b1"]);
        expect(find({ tags: { $regex: "topic:animal" } })).toEqual([]);
        expect(find({ title: { $regex: "^\\QC.t\\E" } })).toEqual([]);
        expect(find({ title: { $regex: "^\\QCat\\E" } })).toEqual(["b1"]);
    });

    it("compares numbers and dates with $gt, $gte, $lt and $lte", () => {
        const db = makeDb();
        const find = (where: Record<string, unknown>) =>
            ids(runParseQuery(db, "books", { where }));
        expect(find({ pageCount: { $gt: 8 } })).toEqual(["b2"]);
        expect(find({ pageCount: { $gte: 8, $lt: 12 } })).toEqual(["b1"]);
        expect(
            find({ lastUploaded: { $lte: date("2025-02-01T00:00:00.000Z") } })
        ).toEqual(["b2", "b3"]);
    });

    it("finds books in a language with $inQuery on their language pointers, and books in none with $eq []", () => {
        const db = makeDb();
        const inLanguage = (isoCode: string) =>
            ids(
                runParseQuery(db, "books", {
                    where: {
                        langPointers: {
                            $inQuery: {
                                where: { isoCode },
                                className: "language",
                            },
                        },
                    },
                })
            );
        expect(inLanguage("en")).toEqual(["b1", "b2"]);
        expect(inLanguage("fr")).toEqual(["b2"]);
        expect(
            ids(
                runParseQuery(db, "books", {
                    where: { langPointers: { $eq: [] } },
                })
            )
        ).toEqual(["b3"]);
    });

    it("supports $or and $and, as the site's language list and level rows send them", () => {
        const db = makeDb();
        // The site's query for its list of languages.
        expect(
            ids(
                runParseQuery(db, "language", {
                    where: {
                        $or: [
                            { usageCount: { $gt: 0 } },
                            { usageCount: { $exists: false } },
                        ],
                    },
                })
            )
        ).toEqual(["en", "fr", "xx"]);
        expect(
            ids(
                runParseQuery(db, "books", {
                    where: {
                        $and: [
                            { tags: "bookshelf:a" },
                            { tags: { $nin: ["level:1"] } },
                        ],
                    },
                })
            )
        ).toEqual(["b2"]);
    });

    it("counts every match, and returns the page of them that order, skip and limit give", () => {
        const db = makeDb();
        expect(runParseQuery(db, "books", { count: 1, limit: 0 })).toEqual({
            results: [],
            count: 3,
        });
        const page = runParseQuery(db, "books", {
            order: "-createdAt",
            skip: 1,
            limit: 1,
            count: 1,
        });
        expect(ids(page)).toEqual(["b2"]);
        expect(page.count).toBe(3);
        // Without count, the answer has none.
        expect(runParseQuery(db, "books", {}).count).toBeUndefined();
    });

    it("orders by several fields, descending with a minus, and by dates", () => {
        const db = makeDb();
        expect(
            ids(runParseQuery(db, "language", { order: "-usageCount,name" }))
        ).toEqual(["en", "fr", "zz", "xx"]);
        expect(
            ids(runParseQuery(db, "books", { order: "lastUploaded" }))
        ).toEqual(["b3", "b2", "b1"]);
    });

    it("returns only the keys asked for, and expands the pointers that include names", () => {
        const [book] = runParseQuery(makeDb(), "books", {
            where: { title: "Cat" },
            keys: "title,langPointers",
            include: "langPointers",
        }).results;
        expect(book).toEqual({
            objectId: "b1",
            title: "Cat",
            createdAt: "2025-01-01T00:00:00.000Z",
            langPointers: [
                {
                    objectId: "en",
                    isoCode: "en",
                    name: "English",
                    usageCount: 3,
                    __type: "Object",
                    className: "language",
                },
            ],
        });
        // Without include, a pointer stays a pointer.
        const [plain] = runParseQuery(makeDb(), "books", {
            where: { title: "Cat" },
            keys: "langPointers",
        }).results;
        expect(plain.langPointers).toEqual([pointer("language", "en")]);
    });

    it("expands each field on an include's path, as a book page's related books ask", () => {
        const db = {
            ...makeDb(),
            relatedBooks: [
                {
                    objectId: "r1",
                    books: [pointer("books", "b1"), pointer("books", "b2")],
                },
            ],
        };
        const [related] = runParseQuery(db, "relatedBooks", {
            where: { books: pointer("books", "b2") },
            include: "books.title,books.langPointers",
        }).results;
        const books = related.books as Record<string, unknown>[];
        // Each book comes whole, as the real server sends it, with its languages expanded too.
        expect(books.map((b) => [b.objectId, b.title, b.className])).toEqual([
            ["b1", "Cat", "books"],
            ["b2", "Dog", "books"],
        ]);
        expect(
            (books[1].langPointers as { isoCode: string }[]).map(
                (l) => l.isoCode
            )
        ).toEqual(["fr", "en"]);
    });

    it("refuses an unsupported operator even where no record would reach it", () => {
        const db = makeDb();
        const textSearch = { $text: { $search: "cat" } };
        // An empty class.
        expect(() =>
            runParseQuery({ books: [] }, "books", {
                where: { title: textSearch },
            })
        ).toThrow(/"\$text"/);
        // A condition after one that no record meets.
        expect(() =>
            runParseQuery(db, "books", {
                where: { title: "No such book", tags: textSearch },
            })
        ).toThrow(/"\$text"/);
        // A branch of $or after one that every record meets, and inside $inQuery and $all.
        expect(() =>
            runParseQuery(db, "books", {
                where: {
                    $or: [
                        { pageCount: { $exists: true } },
                        { title: textSearch },
                    ],
                },
            })
        ).toThrow(/"\$text"/);
        expect(() =>
            runParseQuery(db, "books", {
                where: {
                    langPointers: {
                        $inQuery: {
                            where: { isoCode: { $nearSphere: 1 } },
                            className: "language",
                        },
                    },
                },
            })
        ).toThrow(/"\$nearSphere"/);
        expect(() =>
            runParseQuery(db, "books", {
                where: { tags: { $all: [{ $elemMatch: {} }] } },
            })
        ).toThrow(/"\$elemMatch"/);
    });

    it("refuses an operator, a parameter or a key that it does not support, and names it", () => {
        const db = makeDb();
        expect(() =>
            runParseQuery(db, "books", {
                where: { title: { $text: { $search: "cat" } } },
            })
        ).toThrow(
            new ParseQueryError(
                'The fake Parse server does not support the operator "$text" (on the field "title").'
            )
        );
        expect(() =>
            runParseQuery(db, "books", { where: { $nor: [] } })
        ).toThrow(/"\$nor"/);
        expect(() =>
            runParseQuery(db, "books", { keys: "$score,title" })
        ).toThrow(/"\$score"/);
        expect(() => runParseQuery(db, "books", { order: "$score" })).toThrow(
            /"\$score"/
        );
        expect(() =>
            runParseQuery(db, "books", { explain: true } as never)
        ).toThrow(/"explain"/);
    });
});
