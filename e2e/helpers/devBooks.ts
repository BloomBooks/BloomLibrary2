import { randomUUID } from "node:crypto";
import { DataSource } from "../../src/connection/DataSource";
import { createParseConnection } from "../../src/connection/ParseConnectionConfig";
import { kDevSiteBaseUrl } from "../devSite";
import {
    getTestAccountPassword,
    TestAccount,
    testAccountEmail,
} from "./account";

// Making books on dev.bloomlibrary.org in a state that a test chooses, and deleting them after.
//
// A test that needs a book in a particular state (owned by the test account, harvested, or with a
// harvest that failed in a particular way) cannot wait for Bloom to upload one and for dev's
// harvester to process it. So these helpers write the book's record on dev's parse server
// directly, signed in as the suite's test account, as an ordinary user may for a book of their
// own. The site then reads that record as it reads any book's.
//
// A record says where the book's files are (`baseUrl`). A made book either borrows the files of a
// book that dev's harvester already processed (`filesFrom`), so that the site's links to its PDF,
// thumbnails and READ view reach real files, or names a folder that holds no files, whose
// harvested files a test serves itself (see helpers/harvestedFiles.ts).
//
// Tests get these through the `devBooks` fixture in fixtures.ts, which deletes every book that a
// test made when the test ends, whether it passed or not.

const kParse = createParseConnection(DataSource.Dev);

/** What a made book's records say made it, so that a later run can find one left behind. */
const kMadeBookUpdateSource = "BloomLibrary2 e2e test";

/** The bucket that Bloom uploads dev's books to. */
const kDevUploadBucketUrl =
    "https://s3.amazonaws.com/BloomLibraryBooks-Sandbox/";

/** The updateSource of the empty record that Bloom's uploads, and makeDevBook, create first. */
const kCreatingUpdateSource = "BloomDesktop via API";

/** The updateSource that the site writes when a person changes a book on its page
 * (src/connection/LibraryUpdates.ts). */
const kSiteUpdateSource = "libraryUserControl";

/** A tag on that empty record, until it is filled in, that tells it from one of Bloom's own
 * uploads: BloomDesktop's end-to-end suite uploads books as the same test account. */
const kHalfMadeTag = "bloomlibrary2-e2e:half-made";

/** Every made book's title starts with this, so that a person who sees one on dev knows it. */
const kMadeBookTitlePrefix = "E2E test book";

/** A book that a run made and has not deleted yet, after this long, was left behind by a run that
 * was stopped; the next run deletes it. Long enough that no test still running uses it. */
const kLeftBehindAfterMs = 30 * 60 * 1000;

/** The harvester's major version that a made book claims to be harvested by (see makeDevBook). */
const kHarvesterVersionNoneReaches = 999;

interface ParseSession {
    userId: string;
    sessionToken: string;
}

/** The test account, as a book record's `uploader` names it. */
function testAccountPointer(session: ParseSession) {
    return { __type: "Pointer", className: "_User", objectId: session.userId };
}

export interface MadeBook {
    /** The book's id on the parse server, which the site's book page uses (`/book/<id>`). */
    id: string;
    title: string;
}

/** A book that dev's harvester processed, whose files a made book can borrow. */
export interface HarvestedDevBook {
    id: string;
    baseUrl: string;
    /** The record's fields that say what files the book has and how to show them. */
    fields: Record<string, unknown>;
}

export interface BookState {
    /** The book's title; by default `kMadeBookTitlePrefix` and a time. */
    title?: string;
    /** Borrow the files of this harvested book, and the fields that describe them. */
    filesFrom?: HarvestedDevBook;
    /** Where the book's files are, when it borrows none; a folder that holds nothing will do. */
    baseUrl?: string;
    /** "Done" by default, which the site takes as harvested. Dev's harvester takes any book in
     * circulation that is "New" or "Updated", so a made book is never in those states. */
    harvestState?: "Done" | "Failed";
    harvestLog?: string[];
    /** Which of the harvester's artifacts the site offers, as the record's `show` field has it
     * (src/model/ArtifactVisibilitySettings.ts); by default, those of `filesFrom`. */
    show?: Record<string, unknown>;
    bookInstanceId?: string;
    /** The book's tags, such as `bookshelf:<url key>`, which puts it on that bookshelf; none by
     * default. */
    tags?: string[];
    /** Whether the book is a draft, which the site lists nowhere; not by default. */
    draft?: boolean;
    /** Whether the book is in circulation; it is by default. One out of circulation is listed
     * nowhere, and dev's harvester leaves it alone too. */
    inCirculation?: boolean;
}

function headers(sessionToken?: string): Record<string, string> {
    return {
        "Content-Type": "application/json",
        "X-Parse-Application-Id": kParse.headers["X-Parse-Application-Id"]!,
        ...(sessionToken ? { "X-Parse-Session-Token": sessionToken } : {}),
    };
}

async function parseRequest(
    method: string,
    path: string,
    body?: unknown,
    sessionToken?: string
): Promise<any> {
    const response = await fetch(kParse.url + path, {
        method,
        headers: headers(sessionToken),
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok)
        throw new ParseError(
            response.status,
            `${method} ${kParse.url}${path} answered ${response.status}: ${text}`
        );
    return text ? JSON.parse(text) : {};
}

class ParseError extends Error {
    constructor(readonly status: number, message: string) {
        super(message);
    }
}

// The key of the site's Firebase project, as src/authentication/firebase/firebase.ts has it.
const kFirebaseApiKey = "AIzaSyACJ7fi7_Rg_bFgTIacZef6OQckr6QKoTY";

/**
 * Sign in to dev's parse server as a test account (`tester` by default), the way the site does after FirebaseUI's
 * form: get a Firebase token for the account's email and password, then hand it to the parse
 * server (connectParseServer in src/connection/ParseServerConnection.ts). Without the password it
 * skips the test (or fails it on CI), as signing in through the page does.
 */
export async function signInToDevParse(
    account: TestAccount = "tester"
): Promise<ParseSession> {
    const password = getTestAccountPassword(account);
    const email = testAccountEmail(account);
    const firebase = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${kFirebaseApiKey}`,
        {
            method: "POST",
            // The key accepts requests from the site's own pages.
            headers: {
                "Content-Type": "application/json",
                Referer: `${kDevSiteBaseUrl}/`,
            },
            body: JSON.stringify({
                email: email,
                password,
                returnSecureToken: true,
            }),
        }
    );
    const firebaseReply = await firebase.json();
    if (!firebase.ok)
        throw new Error(
            `Firebase would not sign in ${email}: ${JSON.stringify(
                firebaseReply.error
            )}`
        );
    const token: string = firebaseReply.idToken;
    await parseRequest("POST", "functions/bloomLink", {
        token,
        id: email,
    });
    const user = await parseRequest("POST", "users", {
        authData: { bloom: { token, id: email } },
        username: email,
        email: email,
    });
    if (!user.sessionToken || !user.objectId)
        throw new Error(`dev's parse server gave no session for ${email}`);
    return { userId: user.objectId, sessionToken: user.sessionToken };
}

/** End the session, so that runs do not pile up sessions on dev. */
export async function signOutOfDevParse(session: ParseSession): Promise<void> {
    await parseRequest("POST", "logout", {}, session.sessionToken);
}

/**
 * Write a book on dev, owned by the test account, in the state that `state` gives.
 *
 * The parse server marks a book new from Bloom for its harvester, and sends the team an email
 * about a new book unless it comes as Bloom's uploads do: an empty record first
 * (updateSource "BloomDesktop via API"), then its fields. So this does the same, and the second
 * write sets the state that the test asked for, which the harvester then leaves alone.
 */
export async function makeDevBook(
    session: ParseSession,
    state: BookState
): Promise<MadeBook> {
    const title =
        state.title ?? `${kMadeBookTitlePrefix} ${new Date().toISOString()}`;
    const baseUrl = state.filesFrom?.baseUrl ?? state.baseUrl;
    if (!baseUrl) throw new Error("A made book needs filesFrom or a baseUrl.");
    const created = await parseRequest(
        "POST",
        "classes/books",
        {
            title,
            bookInstanceId: state.bookInstanceId ?? randomUUID(),
            uploader: testAccountPointer(session),
            // This is the one updateSource that creates a book without emailing the team about a
            // new book, but it makes the parse server mark the book "New", for the harvester.
            // Out of circulation, the book is hidden from dev's harvester until it is filled in.
            updateSource: kCreatingUpdateSource,
            tags: [kHalfMadeTag],
            inCirculation: false,
        },
        session.sessionToken
    );
    const id: string = created.objectId;
    try {
        await fillInMadeBook(session, id, state, title, baseUrl);
    } catch (error) {
        // The caller never gets the half-made book's id, so it cannot delete it.
        await deleteDevBook(session, id);
        throw error;
    }
    return { id, title };
}

async function fillInMadeBook(
    session: ParseSession,
    id: string,
    state: BookState,
    title: string,
    baseUrl: string
): Promise<void> {
    await parseRequest(
        "PUT",
        `classes/books/${id}`,
        {
            ...(state.filesFrom?.fields ?? {}),
            title,
            allTitles: JSON.stringify({ en: title }),
            baseUrl,
            harvestState: state.harvestState ?? "Done",
            harvestLog: state.harvestLog ?? [],
            inCirculation: state.inCirculation ?? true,
            draft: state.draft ?? false,
            // The harvester also takes a book in circulation that a harvester older than itself
            // harvested, or that no harvester did, whatever its harvestState. A version that no
            // harvester will reach keeps dev's harvester from replacing the state that the test
            // set.
            harvesterMajorVersion: kHarvesterVersionNoneReaches,
            harvesterMinorVersion: 0,
            ...(state.show ? { show: state.show } : {}),
            // Leave out the empty record's tags: kHalfMadeTag, and the one that the parse server
            // gave it, which says that the book waits for a moderator to look at it.
            tags: state.tags ?? [],
            updateSource: kMadeBookUpdateSource,
        },
        session.sessionToken
    );
}

/** Delete a made book. A book that is already gone (another run deleted it) counts as deleted. */
export async function deleteDevBook(
    session: ParseSession,
    id: string
): Promise<void> {
    try {
        await parseRequest(
            "DELETE",
            `classes/books/${id}`,
            undefined,
            session.sessionToken
        );
    } catch (error) {
        if (!(error instanceof ParseError && error.status === 404)) throw error;
    }
}

/**
 * Delete the books that a run made and could not delete, because it was stopped. A book made in
 * the last half hour is left alone: another run may be using it.
 */
export async function deleteBooksLeftBehind(
    session: ParseSession
): Promise<void> {
    const where = {
        uploader: testAccountPointer(session),
        $or: [
            { updateSource: kMadeBookUpdateSource },
            // A run stopped between makeDevBook's two writes leaves the first one's record.
            { updateSource: kCreatingUpdateSource, tags: kHalfMadeTag },
            // A test that changed the book through the site's own controls leaves the
            // updateSource that the site writes, which a person's change writes too. Only a made
            // book claims a harvester version that no harvester reaches, and the site never
            // writes that field.
            {
                updateSource: kSiteUpdateSource,
                harvesterMajorVersion: kHarvesterVersionNoneReaches,
                title: { $regex: `^${kMadeBookTitlePrefix}` },
            },
        ],
        createdAt: {
            $lt: {
                __type: "Date",
                iso: new Date(Date.now() - kLeftBehindAfterMs).toISOString(),
            },
        },
    };
    const found = await parseRequest(
        "GET",
        `classes/books?keys=objectId&limit=100&where=${encodeURIComponent(
            JSON.stringify(where)
        )}`,
        undefined,
        session.sessionToken
    );
    for (const book of found.results ?? [])
        await deleteDevBook(session, book.objectId);
}

/** How many of the books with these ids are still on dev, for checking that a test cleaned up. */
export async function countMadeBooks(ids: string[]): Promise<number> {
    if (ids.length === 0) return 0;
    const where = { objectId: { $in: ids } };
    const found = await parseRequest(
        "GET",
        `classes/books?count=1&limit=0&where=${encodeURIComponent(
            JSON.stringify(where)
        )}`
    );
    return found.count;
}

// The fields of a harvested book that say what files it has and how the site should show them.
const kFieldsThatDescribeFiles = [
    "langPointers",
    "show",
    "harvestStartedAt",
    "lastUploaded",
    "pageCount",
    "features",
    "license",
    "copyright",
    "bloomPUBVersion",
];

/** The usernames of the test accounts of this suite and of BloomDesktop's (e2e-…@example.org). */
const kTestAccountUsername = /^e2e-[^@]*@example\.org$/i;

/** What a test needs of the harvested book whose files it borrows, beyond its PDF. */
export interface HarvestedBookWanted {
    /** A space in the name of the book's folder, which its files are named after. */
    spaceInName?: boolean;
    /** Nobody hid the PDF, the harvester made the ePUB and a BloomPUB (a .bloompub, not an
     * older .bloomd), and nobody hid either. */
    everyDownload?: boolean;
}

/** Whether a format's entry in a record's `show` field offers it, as the site decides
 * (src/model/ArtifactVisibilitySettings.ts): it exists, and nobody decided to hide it. */
function isShown(entry: Record<string, unknown> | undefined): boolean {
    return (
        !!entry &&
        entry.exists !== false &&
        entry.user !== false &&
        entry.librarian !== false &&
        entry.harvester !== false
    );
}

/**
 * Find a book on dev that the harvester processed, that has the PDF that Bloom uploads, and that
 * someone other than the suite's test accounts uploaded, so that a made book can borrow its files
 * and a test can use it as a book that none of those accounts owns. Which book it is does not
 * matter, and changes as dev's books change.
 */
export async function findHarvestedDevBookWithPdf(
    session: ParseSession,
    wanted: HarvestedBookWanted = {}
): Promise<HarvestedDevBook> {
    const where = {
        harvestState: "Done",
        inCirculation: true,
        baseUrl: { $exists: true },
        uploader: { $ne: testAccountPointer(session) },
    };
    // BloomDesktop's end-to-end suite uploads books to dev as the other test accounts too, and a
    // run of it can make the most recent books all theirs, so this looks a few pages deep.
    const kPageSize = 20;
    const kPages = 5;
    for (let page = 0; page < kPages; page++) {
        const found = await parseRequest(
            "GET",
            `classes/books?limit=${kPageSize}&skip=${
                page * kPageSize
            }&order=-updatedAt&include=uploader&keys=${[
                "baseUrl",
                "uploader.username",
                ...kFieldsThatDescribeFiles,
            ].join(",")}&where=${encodeURIComponent(JSON.stringify(where))}`
        );
        const books = found.results ?? [];
        for (const book of books) {
            if (kTestAccountUsername.test(book.uploader?.username ?? ""))
                continue;
            const baseUrl: string = book.baseUrl;
            // Any uploader writes their own baseUrl, so the test fetches only from dev's own bucket.
            if (!baseUrl.startsWith(kDevUploadBucketUrl)) continue;
            // The PDF is in the book's folder, named after the folder (getRawBookNameFromUrl in
            // src/components/BookDetail/ArtifactHelper.ts).
            const folder = baseUrl.replace(/%2f$/i, "").split(/%2f/i).pop();
            if (!folder) continue;
            // S3 writes a space in the folder's name as "+".
            if (wanted.spaceInName && !folder.includes("+")) continue;
            if (
                wanted.everyDownload &&
                !(
                    ["pdf", "epub", "bloomReader"].every((format) =>
                        isShown(book.show?.[format])
                    ) && book.bloomPUBVersion >= 1
                )
            )
                continue;
            const pdfUrl = `${baseUrl}${folder}.pdf`;
            const head = await fetch(pdfUrl, {
                method: "HEAD",
                redirect: "error",
            });
            if (!head.ok) continue;
            const fields: Record<string, unknown> = {};
            for (const key of kFieldsThatDescribeFiles)
                if (book[key] !== undefined) fields[key] = book[key];
            return { id: book.objectId, baseUrl, fields };
        }
        if (books.length < kPageSize) break;
    }
    throw new Error(
        `dev.bloomlibrary.org has no recently harvested book with an uploaded PDF, uploaded by ` +
            `someone other than the test accounts, among the ${
                kPageSize * kPages
            } most recently changed, so a made book has no files to borrow.`
    );
}

/** A book's record on dev as the search tests read it: the fields that a search's facets match,
 * with its languages' and its uploader's records in place of the pointers to them. */
export interface DevBookRecord {
    objectId: string;
    title: string;
    tags?: string[];
    features?: string[];
    publisher?: string;
    originalPublisher?: string;
    copyright?: string;
    license?: string;
    country?: string;
    brandingProjectName?: string;
    langPointers?: { isoCode: string }[];
    uploader?: { username?: string };
}

const kSearchedFields = [
    "title",
    "tags",
    "features",
    "publisher",
    "originalPublisher",
    "copyright",
    "license",
    "country",
    "brandingProjectName",
    "langPointers.isoCode",
    "uploader.username",
];

function searchedFieldsQuery(where: unknown, limit: number): string {
    return `classes/books?limit=${limit}&include=langPointers,uploader&keys=${kSearchedFields.join(
        ","
    )}&where=${encodeURIComponent(JSON.stringify(where))}`;
}

/** The tags of the levels that a person can set on a book. */
export const kLevelTags = ["level:1", "level:2", "level:3", "level:4"];

/** Whether the book is at `level` as the site's level filter sees it: its own level, or, when it
 * has none, the computed one. */
export function isDevBookAtLevel(book: DevBookRecord, level: string): boolean {
    const tags = book.tags ?? [];
    const own = tags.filter((t) => kLevelTags.includes(t));
    return own.length
        ? own.every((t) => t === `level:${level}`)
        : tags.includes(`computedLevel:${level}`);
}

/**
 * The records on dev of the books with these ids, with the fields that a search's facets match,
 * read from the test's own process. Fails when one of them is not on dev, unless
 * `leaveOutDeleted`: a page that lists dev's books can list a book that another test run made
 * and has deleted since, and such a book is then left out.
 */
export async function readDevBooks(
    ids: string[],
    options: { leaveOutDeleted?: boolean } = {}
): Promise<DevBookRecord[]> {
    const books: DevBookRecord[] = [];
    // A few at a time: dev's server answers 404 to a query whose address is much longer.
    const kAtATime = 20;
    for (let i = 0; i < ids.length; i += kAtATime) {
        const some = ids.slice(i, i + kAtATime);
        const found = await parseRequest(
            "GET",
            searchedFieldsQuery({ objectId: { $in: some } }, some.length)
        );
        books.push(...(found.results ?? []));
    }
    const missing = ids.filter((id) => !books.some((b) => b.objectId === id));
    if (missing.length && !options.leaveOutDeleted)
        throw new Error(`dev has no books with the ids ${missing.join(", ")}`);
    return books;
}

/**
 * The most recently changed books on dev that the site lists (in circulation, not drafts, with
 * files), with the fields that a search's facets match, so that a test can take from them values
 * that dev's books have.
 */
export async function sampleDevBooks(count: number): Promise<DevBookRecord[]> {
    const where = {
        inCirculation: true,
        draft: false,
        rebrand: false,
        baseUrl: { $exists: true },
    };
    const found = await parseRequest(
        "GET",
        `${searchedFieldsQuery(where, count)}&order=-updatedAt`
    );
    return found.results ?? [];
}

/** What a book's record on dev says about its harvest, and whether it is in circulation. */
export interface DevBookHarvest {
    harvestState?: string;
    harvesterMajorVersion?: number;
    harvestStartedAt?: unknown;
    inCirculation?: boolean;
}

/** The harvest fields of the record of a book on dev, read from the test's own process. */
export async function readDevBookHarvest(id: string): Promise<DevBookHarvest> {
    const found = await parseRequest(
        "GET",
        `classes/books?keys=harvestState,harvesterMajorVersion,harvestStartedAt,inCirculation&where=${encodeURIComponent(
            JSON.stringify({ objectId: id })
        )}`
    );
    const record = found.results?.[0];
    if (!record) throw new Error(`dev has no book with the id ${id}`);
    const { objectId, createdAt, updatedAt, ...fields } = record;
    return fields;
}
