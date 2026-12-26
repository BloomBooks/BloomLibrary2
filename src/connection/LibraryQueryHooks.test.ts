import { IFilter } from "../IFilter";
import axios from "axios";
import { randomUUID } from "node:crypto";
import { constructParseBookQuery } from "./LibraryQueryHooks";

// for unit test database.
const headers = {
    "Content-Type": "application/json",
    "X-Parse-Application-Id": "r1H3zle1Iopm1IB30S4qEtycvM4xYjZ85kRChjkM",
};

const unitTestBaseUrl =
    "https://bloom-parse-server-unittest.azurewebsites.net/parse/";

// The unit-test Parse server is shared: the nightly, the checks of every pull request and every
// developer run these tests against it, sometimes at the same time. So each run makes its own
// user and its own books, starts the bookInstanceId of each of its books with the run's id, and
// searches only among its own books. A book that another run made, or left behind because it
// stopped before its afterAll, is then never counted.
const testBookIdPrefix = "LibraryQueryHooksTest-";
const runId = randomUUID();
const runBookIdPrefix = `${testBookIdPrefix}${runId}-`;
const thisRunsBooks = { bookInstanceId: { $regex: `^${runBookIdPrefix}` } };
// A run takes a minute or two, so anything of these tests that is older than this was left
// behind by a run that ended without cleaning up.
const staleAfterMs = 60 * 60 * 1000;

async function getBook(filter: IFilter) {
    const params: any = constructParseBookQuery(
        { keys: "title", count: 5 },
        filter,
        ["region:Pacific", "topic:Math", "bookshelf:Enabling writers workshops"]
    );
    // Only this run's books.
    Object.assign(params.where, thisRunsBooks);
    return axios.get(`${unitTestBaseUrl}classes/books`, {
        headers,
        params,
    });
}
let booksMade = 0;
async function createBook(book: any) {
    // We have a rule on the server which says all books must have a title, bookInstanceId, and uploader
    book.title = book.title || "test title";
    book.bookInstanceId = `${runBookIdPrefix}${++booksMade}`;

    const result = await axios.post(`${unitTestBaseUrl}classes/books`, book, {
        headers,
    });
    return result.data.objectId;
}

async function createUser(username: string, password: string) {
    const result = await axios.post(
        `${unitTestBaseUrl}users`,
        { username, password, email: username },
        {
            headers,
        }
    );
    return [result.data.objectId, result.data.sessionToken];
}

async function loginUser(username: string, password: string) {
    try {
        const result = await axios.get(`${unitTestBaseUrl}login`, {
            headers,
            params: { username, password },
        });
        return [result.data.objectId, result.data.sessionToken];
    } catch (error) {
        return undefined;
    }
}

async function deleteBook(id: string) {
    return axios.delete(`${unitTestBaseUrl}classes/books/${id}`, {
        headers,
    });
}

// Even though the unit test database is about as wide open as it can be,
// parse only allows us to delete a user if logged in as that user.
async function deleteUser(id: string, sessionToken: string) {
    return axios.delete(`${unitTestBaseUrl}users/${id}`, {
        headers: { ...headers, "X-Parse-Session-Token": sessionToken },
    });
}

// This run's own user, so that no other run deletes the uploader of this run's books.
// Copies of these tests that predate run ids (still on older branches) share the one user
// "Fred_XYZ@example.com".
const testUserNamePrefix = "Fred_XYZ";
const testUserName = `${testUserNamePrefix}_${runId}@example.com`;
const testUserPassword = "nonsense";

async function deleteBooksWhere(where: object) {
    const books = await axios.get(`${unitTestBaseUrl}classes/books`, {
        headers,
        params: { where, keys: "objectId", limit: 1000 },
    });
    await Promise.all(
        books.data.results.map((book: { objectId: string }) =>
            ignoreIfAlreadyDeleted(deleteBook(book.objectId))
        )
    );
}

// Two runs that start together can both find the same leftovers, and only the first one's
// delete succeeds. Parse answers the other with error 101 (object not found) for a book, and
// for a user with 209 (invalid session token), since his sessions went with him.
async function ignoreIfAlreadyDeleted(deletion: Promise<unknown>) {
    try {
        await deletion;
    } catch (error) {
        const code = (error as any)?.response?.data?.code;
        if (code !== 101 && code !== 209) {
            throw error;
        }
    }
}

// Deletes what runs that stopped before their afterAll left behind. It leaves alone everything
// newer than staleAfterMs, which may belong to a run that is still going.
async function cleanupLeftovers() {
    const olderThanStale = {
        __type: "Date",
        iso: new Date(Date.now() - staleAfterMs).toISOString(),
    };
    await Promise.all([
        deleteBooksWhere({
            $or: [
                { bookInstanceId: { $regex: `^${testBookIdPrefix}` } },
                { bookInstanceId: { $in: [title1, title2, title3] } },
            ],
            createdAt: { $lt: olderThanStale },
        }),
        deleteTestUsersCreatedBefore(olderThanStale),
    ]);
}

async function deleteTestUsersCreatedBefore(date: object) {
    const users = await axios.get(`${unitTestBaseUrl}users`, {
        headers,
        params: {
            where: {
                username: { $regex: `^${testUserNamePrefix}` },
                createdAt: { $lt: date },
            },
            keys: "username",
            limit: 1000,
        },
    });
    await Promise.all(
        users.data.results.map(async (user: { username: string }) => {
            const login = await loginUser(user.username, testUserPassword);
            if (login) {
                const [id, sessionToken] = login;
                await ignoreIfAlreadyDeleted(deleteUser(id, sessionToken));
            }
        })
    );
}

let fredData: string[] | undefined;

// Deletes this run's books and user.
async function cleanup() {
    await deleteBooksWhere(thisRunsBooks);
    if (fredData) {
        const [fredId, sessionToken] = fredData;
        await deleteUser(fredId, sessionToken);
    }
}

const title1 = "Bloom library 2 test about 1 anunlikelykeyword title";
const title2 =
    " test Enabling writers workshops book about topic:Math in the Pacific from bookdash.org";
const title3 = "Another book with anunlikelykeyword";

beforeAll(async () => {
    try {
        await cleanupLeftovers();
        fredData = await createUser(testUserName, testUserPassword);
        const [fredId] = fredData;
        await createBook({
            title: title1,
            search: title1,
            uploader: {
                __type: "Pointer",
                className: "_User",
                objectId: fredId,
            },
            tags: [
                "topic:Math",
                "region:Pacific",
                "bookshelf:Enabling writers workshops",
            ],
            copyright: "Copyright © 2014, Nicole and bookdash.org",
            publisher: "Unlikely Publisher",
            baseUrl: "non-empty",
        });
        // This is there specifically to NOT be found by tag searches or the copyright search
        // It SHOULD be found by the uploader search, however.
        // In particular it has the bookshelf tag but not the unlikely keyword.
        await createBook({
            title: title2,
            search: title2,
            uploader: {
                __type: "Pointer",
                className: "_User",
                objectId: fredId,
            },
            tags: ["bookshelf:Enabling writers workshops"],
            baseUrl: "non-empty",
        });
        // This one has the unlikely keyword but not the bookshelf tag.
        await createBook({
            title: title3,
            search: title3,
            uploader: {
                __type: "Pointer",
                className: "_User",
                objectId: fredId,
            },
            publisher: "Unlikely Publisher",
            originalPublisher: "Unlikely Original Publisher",
            baseUrl: "non-empty",
        });
    } catch (error) {
        console.log(JSON.stringify(error));
        throw error;
    }
}, 60000); // This function can take a while to run, give it up to 60s

afterAll(async () => {
    await cleanup();
}, 60000); // This function can take a while to run, give it up to 60s

it("retrieves a parse book using full-text search", async () => {
    try {
        const result = await getBook({ search: "anunlikelykeyword" });
        expect(result.data.results.length).toBe(2);
        const titles = result.data.results.map(
            (x: { title: string }) => x.title
        );
        expect(titles).toEqual(expect.arrayContaining([title1, title3]));
    } catch (error) {
        console.log("full-text error: " + JSON.stringify(error));
        throw error;
    }
});

it("retrieves a parse book using case-insensitive RE on uploader", async () => {
    const result = await getBook({
        // Lower case, to check that the match ignores case.
        search: `uploader:${testUserName.toLowerCase()}`,
    });
    expect(result.data.results.length).toBe(3);
    const titles = result.data.results.map((x: { title: string }) => x.title);
    expect(titles).toEqual(expect.arrayContaining([title1, title2, title3]));
});

it("retrieves a parse book using case-insensitive RE on copyright", async () => {
    const result = await getBook({ search: "copyright:bookdash.org" });
    expect(result.data.results.length).toBe(1);
    expect(result.data.results[0].title).toBe(title1);
});

it("retrieves a book with region:Pacific, but not the word Pacific in title", async () => {
    const result = await getBook({ search: "region:Pacific" });
    expect(result.data.results.length).toBe(1);
    expect(result.data.results[0].title).toBe(title1);
});

it("retrieves a book with topic:Math in tags, but not one with that string in title", async () => {
    const result = await getBook({ search: "topic:Math" });
    expect(result.data.results.length).toBe(1);
    expect(result.data.results[0].title).toBe(title1);
});

// Previously this test failed because one of the two words was "book", which gets removed.
it("retrieves a book with a quoted string, but not one with the two words separately", async () => {
    const result = await getBook({ search: '"test about"' });
    expect(result.data.results.length).toBe(1);
    expect(result.data.results[0].title).toBe(title1);
});

it("retrieves a book with quoted tag value", async () => {
    const result = await getBook({
        search: "bookshelf:Enabling writers workshops anunlikelykeyword",
    });
    expect(result.data.results.length).toBe(1);
    expect(result.data.results[0].title).toBe(title1);
});

it("retrieves a book with quoted publisher value", async () => {
    const result = await getBook({
        search: 'publisher: "Unlikely Publisher"',
    });
    expect(result.data.results.length).toBe(2);
    // we're not specifying an order
    expect(
        result.data.results.some((x: { title: string }) => x.title === title1)
    );
    expect(
        result.data.results.some((x: { title: string }) => x.title === title3)
    );
});

it("retrieves a book with quoted originalPublisher value", async () => {
    const result = await getBook({
        search: 'originalPublisher: "Unlikely Original Publisher"',
    });
    expect(result.data.results.length).toBe(1);
    expect(result.data.results[0].title).toBe(title3);
});

it("doesn't crash with a facet non-value", async () => {
    const result = await getBook({
        search: "publisher:",
    });
    expect(result.data.results.length).toBe(2);
    expect(
        result.data.results.some((x: { title: string }) => x.title === title1)
    );
    expect(
        result.data.results.some((x: { title: string }) => x.title === title3)
    );
});

// Unit tests that don't use axios have been moved to LibraryQueryHooksFast.test.ts
