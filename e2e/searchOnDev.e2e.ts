import { expect, test } from "./fixtures";
import { getAllBookIds } from "./helpers/collectionPage";
import {
    DevBookRecord,
    readDevBooks,
    sampleDevBooks,
} from "./helpers/devBooks";
import {
    getPagePath,
    getSearchResultCount,
    isSearchDeeperOffered,
    searchDeeper,
    searchFor,
    watchSearchAnswers,
} from "./helpers/searchPage";

// What dev.bloomlibrary.org's own server finds for a search: a plain search, and a search with each
// kind of facet, shows only books that match it, checked against each book's own record on dev;
// and "Search Deeper" finds books by more than their titles. searchPage.e2e.ts checks, on the fake
// library, what the page does with the books that a search finds.
//
// dev's books change as people use it, so each test takes its search's value from the books that
// dev holds now (sampleDevBooks), and checks every book that the server sent for the search
// (watchSearchAnswers), not only the cards in view, from its record.

let sample: DevBookRecord[] = [];

test.beforeAll(async () => {
    sample = await sampleDevBooks(500);
});

/** A word of at least four letters in `text`, or undefined. */
function wordIn(text: string | undefined): string | undefined {
    return (text ?? "")
        .split(/[\s,.;:()"'!?«»©]+/)
        .find((w) => /^\p{L}{4,}$/u.test(w));
}

/** The first value that `pick` finds in one of the sampled books. */
function valueFromSample(
    what: string,
    pick: (book: DevBookRecord) => string | undefined
): string {
    for (const book of sample) {
        const value = pick(book);
        if (value) return value;
    }
    throw new Error(
        `None of the ${sample.length} most recently changed books on dev has ${what}.`
    );
}

const contains = (field: string | undefined, value: string) =>
    (field ?? "").toLowerCase().includes(value.toLowerCase());

const kLevelTags = ["level:1", "level:2", "level:3", "level:4"];

/** Whether the book is at `level`: its own level, or, when it has none, the computed one. */
function isAtLevel(book: DevBookRecord, level: string): boolean {
    const tags = book.tags ?? [];
    const own = tags.filter((t) => kLevelTags.includes(t));
    return own.length
        ? own.every((t) => t === `level:${level}`)
        : tags.includes(`computedLevel:${level}`);
}

interface FacetCase {
    /** What the search finds, in words, for the test's title. */
    finds: string;
    /** The search, made from what dev's books hold now. */
    search: () => string;
    /** Whether a book that the search shows matches it. */
    matches: (book: DevBookRecord, search: string) => boolean;
}

/** The value of the facet in a search such as "publisher:pratham". */
const valueOf = (search: string, facet: string) =>
    new RegExp(`${facet}:(\\S+)`).exec(search)![1];

const kFacetCases: FacetCase[] = [
    {
        finds:
            "a plain search: books whose titles hold the words, in that order",
        search: () =>
            valueFromSample("a title with two words of four letters", (b) => {
                const words = b.title.split(/\s+/);
                const i = words.findIndex(
                    (w, j) =>
                        /^\p{L}{4,}$/u.test(w) &&
                        /^\p{L}{4,}$/u.test(words[j + 1] ?? "")
                );
                return i < 0 ? undefined : `${words[i]} ${words[i + 1]}`;
            }),
        matches: (book, search) => contains(book.title, search),
    },
    {
        finds: "title: books whose titles hold the value",
        search: () =>
            `title:${valueFromSample("a title", (b) => wordIn(b.title))}`,
        matches: (book, search) =>
            contains(book.title, valueOf(search, "title")),
    },
    {
        finds: "level: books at that level, their own or else the computed one",
        search: () =>
            `level:${valueFromSample(
                "a level",
                (b) =>
                    b.tags?.find((t) => kLevelTags.includes(t))?.split(":")[1]
            )}`,
        matches: (book, search) => isAtLevel(book, valueOf(search, "level")),
    },
    {
        finds: "feature: books with that feature",
        search: () =>
            `feature:${valueFromSample("a feature", (b) =>
                b.features?.find(
                    (f) => /^[a-zA-Z]+$/.test(f) && f !== "activity"
                )
            )}`,
        matches: (book, search) =>
            (book.features ?? []).includes(valueOf(search, "feature")),
    },
    {
        finds: "language: books in that language",
        search: () =>
            `language:${valueFromSample(
                "a language",
                (b) => b.langPointers?.[0]?.isoCode
            )}`,
        matches: (book, search) =>
            (book.langPointers ?? []).some(
                (l) => l.isoCode === valueOf(search, "language")
            ),
    },
    {
        // The value is only the address's domain, such as "@example.org", so that no person's
        // address appears in a test's report.
        finds: "uploader: books whose uploader's address holds the value",
        search: () =>
            `uploader:${valueFromSample(
                "an uploader",
                (b) =>
                    /^[^@\s]+(@[^@\s]+)$/.exec(b.uploader?.username ?? "")?.[1]
            )}`,
        matches: (book, search) =>
            contains(book.uploader?.username, valueOf(search, "uploader")),
    },
    {
        finds: "publisher: books whose publisher holds the value",
        search: () =>
            `publisher:${valueFromSample("a publisher", (b) =>
                wordIn(b.publisher)
            )}`,
        matches: (book, search) =>
            contains(book.publisher, valueOf(search, "publisher")),
    },
    {
        finds:
            "originalPublisher: books whose original publisher holds the value",
        search: () =>
            `originalPublisher:${valueFromSample("an original publisher", (b) =>
                wordIn(b.originalPublisher)
            )}`,
        matches: (book, search) =>
            contains(
                book.originalPublisher,
                valueOf(search, "originalPublisher")
            ),
    },
    {
        finds: "copyright: books whose copyright holds the value",
        search: () =>
            `copyright:${valueFromSample("a copyright", (b) =>
                wordIn(b.copyright)
            )}`,
        matches: (book, search) =>
            contains(book.copyright, valueOf(search, "copyright")),
    },
    {
        finds: "license: books with exactly that license",
        search: () =>
            `license:${valueFromSample("a license", (b) =>
                /^[\w-]+$/.test(b.license ?? "") ? b.license : undefined
            )}`,
        matches: (book, search) =>
            (book.license ?? "").toLowerCase() ===
            valueOf(search, "license").toLowerCase(),
    },
    {
        finds: "country: books whose country holds the value",
        search: () =>
            `country:${valueFromSample("a country", (b) => wordIn(b.country))}`,
        matches: (book, search) =>
            contains(book.country, valueOf(search, "country")),
    },
    {
        finds: "branding: books whose branding holds the value",
        search: () =>
            `branding:${valueFromSample("a branding other than Default", (b) =>
                b.brandingProjectName && b.brandingProjectName !== "Default"
                    ? wordIn(b.brandingProjectName.replace(/[-_]/g, " "))
                    : undefined
            )}`,
        matches: (book, search) =>
            contains(book.brandingProjectName, valueOf(search, "branding")),
    },
    {
        // A topic alone is not found (BL-17624), so it is searched beside a level.
        finds: "level: with topic: books at that level with that topic",
        search: () =>
            valueFromSample("a topic and a level", (b) => {
                const topic = b.tags?.find((t) => /^topic:\S+$/.test(t));
                const level = b.tags?.find((t) => kLevelTags.includes(t));
                return topic && level ? `${level} ${topic}` : undefined;
            }),
        matches: (book, search) =>
            isAtLevel(book, valueOf(search, "level")) &&
            (book.tags ?? []).includes(`topic:${valueOf(search, "topic")}`),
    },
];

for (const facetCase of kFacetCases) {
    test(`on dev, a search shows only books that match it: ${facetCase.finds}`, async ({
        page,
    }) => {
        const search = facetCase.search();
        await page.goto("/");
        const answers = watchSearchAnswers(page);
        await searchFor(page, search);

        // Reading the page's books scrolls every row into view, so that each asks for its books.
        let shownIds: string[] = [];
        await expect
            .poll(
                async () => {
                    shownIds = await getAllBookIds(page);
                    return shownIds.length;
                },
                { message: `Searching dev for "${search}" should show books` }
            )
            .toBeGreaterThan(0);
        await expect
            .poll(
                () => shownIds.filter((id) => !answers.bookIds().includes(id)),
                {
                    message:
                        "every book that the page shows should have come in an answer to its search",
                }
            )
            .toEqual([]);
        // Every book that the server sent, whether or not its card is in view.
        const found = await readDevBooks(answers.bookIds());
        const notMatching = found.filter((b) => !facetCase.matches(b, search));
        expect(
            notMatching.map((b) => `${b.objectId} "${b.title}"`),
            `the books that dev's server found for "${search}" and that do not match it, of ${found.length}`
        ).toEqual([]);
    });
}

test("on dev, Search Deeper searches the words in more than titles, and is then no longer offered", async ({
    page,
}) => {
    // A topic's word, which the library's search index holds for books whose titles lack it.
    const word = valueFromSample("a one-word topic", (b) =>
        b.tags
            ?.find((t) => /^topic:\p{L}{4,}$/u.test(t))
            ?.substring("topic:".length)
    );
    await page.goto("/");
    await searchFor(page, word);
    expect(await isSearchDeeperOffered(page)).toBe(true);

    await searchDeeper(page);
    expect(getPagePath(page)).toBe(`/:search:deeper:${word}`);
    expect(await getSearchResultCount(page)).toBeGreaterThan(0);
    let shownIds: string[] = [];
    await expect
        .poll(async () => {
            shownIds = await getAllBookIds(page);
            return shownIds.length;
        })
        .toBeGreaterThan(0);
    const titlesWithoutTheWord = (await readDevBooks(shownIds))
        .filter((b) => !contains(b.title, word))
        .map((b) => b.title);
    expect(
        titlesWithoutTheWord.length,
        `Search Deeper for "${word}" should find books whose titles lack the word`
    ).toBeGreaterThan(0);
    expect(await isSearchDeeperOffered(page)).toBe(false);
});
