import { expect, test } from "./fixtures";
import { getAllBookIds, openCollectionPage } from "./helpers/collectionPage";
import {
    DevBookRecord,
    isDevBookAtLevel,
    readDevBooks,
    sampleDevBooks,
} from "./helpers/devBooks";

// What dev.bloomlibrary.org's own server finds for a language's page and for a page whose address
// chains a level and a topic: every book that the page lists matches, checked against the book's
// own record on dev. languageTopicLevelFeaturePages.e2e.ts checks, on the fake library, what these
// pages do with the books that they get.
//
// dev's books change as people use it, so each test takes its language, level and topic from a
// book that dev holds now (sampleDevBooks).

let sample: DevBookRecord[] = [];

test.beforeAll(async () => {
    sample = await sampleDevBooks(500);
});

const isInLanguage = (book: DevBookRecord, code: string) =>
    (book.langPointers ?? []).some((l) => l.isoCode === code);

/** The titles of the books on the page whose records do not pass `matches`. */
async function listedBooksThatDoNotMatch(
    ids: string[],
    matches: (book: DevBookRecord) => boolean
): Promise<string[]> {
    const records = await readDevBooks(ids, { leaveOutDeleted: true });
    return records.filter((b) => !matches(b)).map((b) => b.title);
}

test("a language's page lists only books in that language", async ({
    page,
}) => {
    const code = sample.find((b) => b.langPointers?.length)?.langPointers![0]
        .isoCode;
    if (!code)
        throw new Error(
            `None of the ${sample.length} most recently changed books on dev has a language.`
        );

    await openCollectionPage(page, `language:${code}`);
    await expect
        .poll(async () => (await getAllBookIds(page)).length)
        .toBeGreaterThan(0);
    const ids = await getAllBookIds(page);
    expect(
        await listedBooksThatDoNotMatch(ids, (b) => isInLanguage(b, code))
    ).toEqual([]);
});

test("a language's page narrowed by a level and a topic in its address lists only books with all three", async ({
    page,
}) => {
    // A book with a topic of one word (so the address needs no escaping) and a level.
    let chosen:
        | { book: DevBookRecord; topic: string; level: string }
        | undefined;
    for (const book of sample) {
        const topic = (book.tags ?? [])
            .map((t) => /^topic:(\w+)$/.exec(t)?.[1])
            .find((t) => t);
        const level = ["1", "2", "3", "4"].find((l) =>
            isDevBookAtLevel(book, l)
        );
        if (topic && level && book.langPointers?.length) {
            chosen = { book, topic, level };
            break;
        }
    }
    if (!chosen)
        throw new Error(
            `None of the ${sample.length} most recently changed books on dev has a language, a level and a one-word topic.`
        );
    const { book, topic, level } = chosen;
    const code = book.langPointers![0].isoCode;

    await openCollectionPage(
        page,
        `language:${code}/:level:${level}/:topic:${topic}`
    );
    // The book that the filters came from is among them.
    await expect.poll(() => getAllBookIds(page)).toContain(book.objectId);
    const ids = await getAllBookIds(page);
    expect(
        await listedBooksThatDoNotMatch(
            ids,
            (b) =>
                isInLanguage(b, code) &&
                isDevBookAtLevel(b, level) &&
                (b.tags ?? []).includes(`topic:${topic}`)
        )
    ).toEqual([]);
});
