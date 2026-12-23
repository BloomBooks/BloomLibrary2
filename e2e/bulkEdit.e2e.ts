// The Bulk Edit page (/bulk, src/components/BulkEdit): a moderator chooses an operation and
// changes every book that the grid's filter finds. These tests run on the fake library, which
// changes only the books that the test declared, in the test's own memory: no request reaches a
// real database (see fakeLibraryWrites.e2e.ts, which checks that guard).
//
// Each test declares books that the filter finds and books that it does not, signs in a made-up
// moderator, runs the edit through the page, and checks what was saved for each book.

import { expect, test } from "./fixtures";
import type { FakeLibrary } from "./fakeLibrary/fakeLibrary";
import { FakeBook, fakeBook, fakeUser } from "./fakeLibrary/data";
import {
    BulkEdit,
    getBulkEditFilterWarning,
    getBulkEditNotice,
    isBulkEditActionEnabled,
    isBulkEditOperationChooserShown,
    openBulkEditPage,
    prepareBulkEdit,
    runBulkEdit,
} from "./helpers/bulkEditPage";

test.use({ serviceWorkers: "block" });

// The copyright that puts a book in the edit's filter, the search that finds it, and a copyright
// that leaves a book out. The filter is a facet of the search, which the page understands at once;
// a tag in the search becomes a tag filter only once the page has loaded the list of tags.
const kTargetCopyright = "Copyright © 2025, Made-up-bulk-edit-target";
const kFilter = "copyright:Made-up-bulk-edit-target";
const kOtherCopyright = "Copyright © 2025, Someone-else";

// What the page writes in every book that it changes.
const kUpdateSource = { updateSource: "bloom-library-bulk-edit" };

/** Books that the filter finds (`found`) and a book that it does not (`left`), each with `fields`. */
function declareBooks(
    fakeLibrary: FakeLibrary,
    found: { title: string; tags?: string[]; features?: string[] }[],
    fields: Record<string, unknown> = {}
): { found: FakeBook[]; left: FakeBook } {
    const books = found.map((b) =>
        fakeBook({
            title: b.title,
            tags: b.tags,
            features: b.features,
            fields: { copyright: kTargetCopyright, ...fields },
        })
    );
    const left = fakeBook({
        title: "A book that the filter leaves out",
        tags: found[0].tags,
        features: found[0].features,
        fields: { copyright: kOtherCopyright, ...fields },
    });
    fakeLibrary.add({ books: [...books, left] });
    return { found: books, left };
}

/** Sign in a made-up moderator, let the fake save changes, and open the page filtered by `kFilter`. */
async function openAsModerator(
    page: Parameters<typeof openBulkEditPage>[0],
    fakeLibrary: FakeLibrary
) {
    await fakeLibrary.signIn(fakeUser({ moderator: true }));
    fakeLibrary.acceptBookWrites();
    await openBulkEditPage(page, kFilter);
}

test.describe(
    "Bulk Edit sets a field of every book that the filter finds",
    () => {
        const cases: {
            edit: BulkEdit;
            // The field's value in each book before the edit.
            before?: Record<string, unknown>;
            saved: Record<string, unknown>;
        }[] = [
            {
                edit: { operation: "Publisher", value: "Made-up Publisher" },
                saved: { publisher: "Made-up Publisher" },
            },
            {
                edit: {
                    operation: "Original Publisher",
                    value: "Made-up Original Publisher",
                },
                saved: { originalPublisher: "Made-up Original Publisher" },
            },
            {
                edit: {
                    operation: "Notes",
                    value: "A made-up librarian's note",
                },
                saved: { librarianNote: "A made-up librarian's note" },
            },
            {
                edit: { operation: "Request Harvest" },
                saved: { harvestState: "Requested" },
            },
            {
                edit: { operation: "Hide Books" },
                saved: { inCirculation: false },
            },
            {
                edit: {
                    operation: "Hide Books",
                    tick: "Un-hide selected books",
                },
                before: { inCirculation: false },
                saved: { inCirculation: true },
            },
            {
                edit: { operation: "Rebrand" },
                saved: { rebrand: true },
            },
            {
                edit: {
                    operation: "Rebrand",
                    tick: "Remove rebrand flag from selected books",
                },
                before: { rebrand: true },
                saved: { rebrand: false },
            },
        ];

        for (const { edit, before, saved } of cases)
            test(`${edit.operation}${
                edit.tick ? ` (${edit.tick})` : ""
            } saves ${JSON.stringify(saved)}`, async ({
                page,
                fakeLibrary,
            }) => {
                const { found, left } = declareBooks(
                    fakeLibrary,
                    [
                        { title: "First found book" },
                        { title: "Second found book" },
                    ],
                    before
                );
                await openAsModerator(page, fakeLibrary);

                await runBulkEdit(page, edit);

                for (const book of found)
                    expect(
                        fakeLibrary.savedBook(book),
                        `"${book.title}" was not saved with only the edit's fields changed`
                    ).toEqual({
                        ...book,
                        ...saved,
                        ...kUpdateSource,
                        updatedAt: expect.any(String),
                    });
                expect(fakeLibrary.savedBook(left)).toEqual(left);
                expect(
                    fakeLibrary
                        .bookWrites()
                        .map((w) => w.objectId)
                        .sort()
                ).toEqual(found.map((b) => b.objectId).sort());
            });
    }
);

test.describe(
    "Bulk Edit adds or removes a tag or a feature only where it changes the book",
    () => {
        const cases: {
            name: string;
            operation: "Tags" | "Features";
            value: string;
            // The tags or features of two books that need the change, each with what it has
            // after it, and of a book that has the change already.
            needs: { before: string[]; after: string[] }[];
            hasAlready: string[];
        }[] = [
            {
                name: "a tag without a prefix is added as tag:",
                operation: "Tags",
                value: "made-up",
                needs: [
                    {
                        before: ["topic:Math"],
                        after: ["topic:Math", "tag:made-up"],
                    },
                    { before: [], after: ["tag:made-up"] },
                ],
                hasAlready: ["tag:made-up"],
            },
            {
                name: "a tag with a prefix is added as it is",
                operation: "Tags",
                value: "topic:Health",
                needs: [
                    { before: [], after: ["topic:Health"] },
                    {
                        before: ["level:1"],
                        after: ["level:1", "topic:Health"],
                    },
                ],
                hasAlready: ["topic:Health"],
            },
            {
                name: "a tag that starts with - is removed",
                operation: "Tags",
                value: "-topic:Math",
                needs: [
                    { before: ["topic:Math", "level:2"], after: ["level:2"] },
                    { before: ["topic:Math"], after: [] },
                ],
                hasAlready: ["level:2"],
            },
            {
                name:
                    "a tag without a prefix that starts with - removes the tag: one",
                operation: "Tags",
                value: "-made-up",
                needs: [
                    { before: ["tag:made-up", "made-up"], after: ["made-up"] },
                    { before: ["level:3", "tag:made-up"], after: ["level:3"] },
                ],
                hasAlready: ["made-up"],
            },
            {
                name: "a feature is added",
                operation: "Features",
                value: "talkingBook",
                needs: [
                    {
                        before: ["activity"],
                        after: ["activity", "talkingBook"],
                    },
                    { before: [], after: ["talkingBook"] },
                ],
                hasAlready: ["talkingBook"],
            },
            {
                name: "a feature that starts with - is removed",
                operation: "Features",
                value: "-talkingBook",
                needs: [
                    {
                        before: ["talkingBook", "activity"],
                        after: ["activity"],
                    },
                    { before: ["quiz", "talkingBook"], after: ["quiz"] },
                ],
                hasAlready: ["activity"],
            },
        ];

        for (const c of cases)
            test(`${c.operation}: ${c.name}`, async ({ page, fakeLibrary }) => {
                const field = c.operation === "Tags" ? "tags" : "features";
                const { found, left } = declareBooks(fakeLibrary, [
                    ...c.needs.map((n, i) => ({
                        title: `Book ${i + 1} that needs the change`,
                        [field]: n.before,
                    })),
                    {
                        title: "A book that has it already",
                        [field]: c.hasAlready,
                    },
                ]);
                const needs = found.slice(0, c.needs.length);
                const hasAlready = found[c.needs.length];
                await openAsModerator(page, fakeLibrary);

                await runBulkEdit(page, {
                    operation: c.operation,
                    value: c.value,
                });

                needs.forEach((book, i) =>
                    expect(
                        fakeLibrary.savedBook(book),
                        `"${book.title}" was not saved with only its ${field} changed`
                    ).toEqual({
                        ...book,
                        [field]: c.needs[i].after,
                        ...kUpdateSource,
                        updatedAt: expect.any(String),
                    })
                );
                expect(fakeLibrary.savedBook(hasAlready)).toEqual(hasAlready);
                expect(fakeLibrary.savedBook(left)).toEqual(left);
                expect(
                    fakeLibrary
                        .bookWrites()
                        .map((w) => w.objectId)
                        .sort()
                ).toEqual(needs.map((b) => b.objectId).sort());
            });
    }
);

test.describe(
    "Bulk Edit is only for a moderator who filtered the books",
    () => {
        test("a visitor who is not signed in is told to sign in, and gets no operations", async ({
            page,
            fakeLibrary,
        }) => {
            declareBooks(fakeLibrary, [{ title: "A found book" }]);

            await openBulkEditPage(page, kFilter);

            expect(await getBulkEditNotice(page)).toBe(
                "You must log in to see this page."
            );
            expect(await isBulkEditOperationChooserShown(page)).toBe(false);
        });

        test("a signed-in user who is not a moderator gets no panel to change books", async ({
            page,
            fakeLibrary,
        }) => {
            declareBooks(fakeLibrary, [{ title: "A found book" }]);
            await fakeLibrary.signIn(fakeUser({ moderator: false }));

            await openBulkEditPage(page, kFilter);

            expect(await getBulkEditNotice(page)).toBe(
                "You must be logged in as a moderator to use this page"
            );
        });

        test("a moderator cannot run an operation until the books are filtered", async ({
            page,
            fakeLibrary,
        }) => {
            declareBooks(fakeLibrary, [{ title: "A found book" }]);
            await fakeLibrary.signIn(fakeUser({ moderator: true }));
            const edit = { operation: "Publisher", value: "Made-up Publisher" };

            await openBulkEditPage(page);
            await prepareBulkEdit(page, edit);

            expect(await getBulkEditFilterWarning(page)).toBe(
                "Filter the target set down first."
            );
            expect(await isBulkEditActionEnabled(page)).toBe(false);

            await openBulkEditPage(page, kFilter);
            await prepareBulkEdit(page, edit);

            expect(await getBulkEditFilterWarning(page)).toBeUndefined();
            expect(await isBulkEditActionEnabled(page)).toBe(true);
        });
    }
);
