// What a test declares the fake library to hold, and how that becomes the records that the fake
// Parse server and the fake Contentful answer from.
//
// A test builds its data with fakeLanguage, fakeBook and fakeCollection, and hands it to the
// fakeLibrary fixture (see fixtures.ts). Each builder fills in what a real record has and the
// test does not care about, so that a test names only what its check depends on. The records'
// shapes are copied from real answers of dev.bloomlibrary.org's Parse server and of Contentful.

import type {
    ContentfulItem,
    ContentfulLink,
    ContentfulSpace,
} from "./contentfulQuery";
import type { ParseDatabase, ParseRecord } from "./parseQuery";
import type { BookOrderingScheme } from "../../src/model/ContentInterfaces";

/** A language of the fake library: a record of Parse's `language` class. */
export interface FakeLanguage {
    objectId: string;
    isoCode: string;
    name: string;
    englishName?: string;
    /** How many books use it. Left out, the fake counts the declared books in it, as the real
     * server's hourly job does. */
    usageCount?: number;
}

/** A book of the fake library: a record of Parse's `books` class. */
export type FakeBook = ParseRecord & { title: string; baseUrl: string };

/** The Bloom API's reading statistics endpoints (`/v1/stats/reading/<endpoint>`). A book's page
 * asks `book` for the line of its own statistics. */
export const kReadingStatsEndpoints = [
    "book",
    "overview",
    "per-book",
    "per-day",
    "locations",
] as const;
export type ReadingStatsEndpoint = typeof kReadingStatsEndpoints[number];

/** The Bloom API, which the site asks for reading statistics (for dev's books too). */
export const kBloomApiHost = "api.bloomlibrary.org";

/** The server that bloom-player asks for the review comments on a dev book once READ tells it who
 * is reading (getReviewApiUrl in src/connection/ApiConnection.ts). */
export const kReviewCommentsHost = "mwatyhkxsprxgnkcbalq.supabase.co";

/**
 * The reading statistics endpoint that a request to `url` asks, or undefined when `url` is not the
 * address of one.
 */
export function readingStatsEndpointOf(
    url: URL
): ReadingStatsEndpoint | undefined {
    if (url.hostname !== kBloomApiHost) return undefined;
    const name = /^\/v1\/stats\/reading\/([^/]+)$/.exec(url.pathname)?.[1];
    return kReadingStatsEndpoints.find((endpoint) => endpoint === name);
}

/** A row of a reading statistics answer, in the API's own format (lower-case column names). */
export type ReadingStatsRow = Record<string, string | number | null>;

/** Everything a test can declare. The language table holds the books' languages. */
export interface FakeLibraryData {
    books?: FakeBook[];
    collections?: ContentfulItem[];
    /** The Contentful entries that let other sites embed the library, made with
     * fakeDomainEmbeddingSettings and fakeEmbeddingSettings. */
    embeddingSettings?: ContentfulItem[];
    /** The rows that each reading statistics endpoint answers with, whatever the filter. An
     * endpoint that the test gives no rows answers with none. */
    readingStats?: Partial<Record<ReadingStatsEndpoint, ReadingStatsRow[]>>;
    /** Groups of books that are related to each other (Parse's `relatedBooks` class), as staff
     * link translations of one book. A book's page lists the others of its group. */
    relatedBooks?: FakeBook[][];
    /** The site's own text in other languages, as Crowdin's files give it to the site
     * (`/translations/<language>/BloomLibrary.org/<file>`): for each language subtag, such as
     * "fr", each string's id and its translation. A language that the test gives none has no
     * translation files, and the site shows its text in English. */
    siteTranslations?: Record<string, Record<string, string>>;
}

/**
 * A made-up user of the fake library, whom the browser can be signed in as (FakeLibrary.signIn).
 * No real server knows the user: its email is at example.invalid, and its Firebase token and Parse
 * session token are made up, so a request that carried them anywhere but the fake would have no
 * right to change anything.
 */
export interface FakeUser {
    /** Its record's id in Parse's `_User` class. */
    objectId: string;
    email: string;
    /** Its id in Firebase. */
    firebaseUid: string;
    /** The token that Firebase gives the site for it, which the site hands to Parse. */
    firebaseIdToken: string;
    /** The session token that Parse gives the site for it. */
    sessionToken: string;
    /** Whether Parse's "moderator" role holds it. */
    moderator: boolean;
}

/** A made-up user; a moderator when `moderator` is true. */
export function fakeUser(options: { moderator?: boolean } = {}): FakeUser {
    const objectId = newObjectId("U");
    const role = options.moderator ? "moderator" : "user";
    return {
        objectId,
        email: `made-up-${role}-${objectId.toLowerCase()}@example.invalid`,
        firebaseUid: `made-up-firebase-uid-${objectId}`,
        firebaseIdToken: `made-up-firebase-id-token-${objectId}`,
        sessionToken: `r:made-up-session-token-${objectId}`,
        moderator: !!options.moderator,
    };
}

/** A row of `per-day` reading statistics: the Bloom Reader sessions on one day (YYYY-MM-DD). */
export function fakeDailyReaderSessions(
    date: string,
    sessions: number
): ReadingStatsRow {
    return {
        datelocal: date,
        bookbranding: "Default",
        country: "Kenya",
        bloomreadersessions: String(sessions),
    };
}

/** A row of `locations` reading statistics: the reads in one city. */
export function fakeCityReads(
    city: string,
    country: string,
    countryCode: string,
    reads: number
): ReadingStatsRow {
    return {
        city,
        region: "-",
        country,
        country_code: countryCode,
        city_latitude_gps: null,
        city_longitude_gps: null,
        cnt: String(reads),
    };
}

/** A row of `per-book` reading statistics for a book that readers started and took quizzes in. */
export function fakeBookReadingStats(
    book: FakeBook,
    options: { started?: number; quizzesTaken?: number } = {}
): ReadingStatsRow {
    return {
        bookinstanceid: `instance-${book.objectId}`,
        booktitle: book.title,
        bookbranding: "Default",
        language: "en",
        started: String(options.started ?? 10),
        finished: "5",
        numquestionsinbook: "4",
        numquizzestaken: String(options.quizzesTaken ?? 3),
        meanpctquestionscorrect: "75",
        medianpctquestionscorrect: "75",
        shelldownloads: "0",
        pdfdownloads: "0",
        epubdownloads: "0",
        bloompubdownloads: "0",
    };
}

let lastId = 0;
/** A new objectId, unique within the run, in the form Parse uses (ten letters and digits). The
 * first letter says what it is: B for a book, L for a language, C for a collection. */
function newObjectId(prefix: string): string {
    lastId++;
    return prefix + lastId.toString(36).padStart(9, "0");
}

/** A language, with its Parse record's fields. `name` is its name in itself (the autonym). */
export function fakeLanguage(
    isoCode: string,
    name: string,
    options: { englishName?: string; usageCount?: number } = {}
): FakeLanguage {
    const language = { objectId: newObjectId("L"), isoCode, name, ...options };
    everyLanguage.set(language.objectId, language);
    return language;
}

// Every language that fakeLanguage made, by objectId, so that the language table can hold the
// languages that the books point to without the test declaring them again.
const everyLanguage = new Map<string, FakeLanguage>();

/** The S3 folder of every fake book's files. */
const kFakeBooksS3Folder = "fake-library";

export interface FakeBookOptions {
    /** The book's title in its first language. Give `titles` for a title in several languages. */
    title?: string;
    /** The book's title in each of its languages, by language tag. */
    titles?: Record<string, string>;
    /** Its languages, in the order Bloom lists them. None makes it a picture book (no text). */
    languages?: FakeLanguage[];
    tags?: string[];
    /** Features such as "talkingBook" and "talkingBook:en" (a feature in one language). */
    features?: string[];
    /** The hash of its images. Books with the same hash, page count, features and edition are
     * near-duplicates. Left out, each book gets its own. */
    bookHashFromImages?: string;
    pageCount?: number;
    edition?: string;
    /** The language of the book's PDF, which the site takes as its first language (lang1Tag).
     * Left out, its first language's tag; null for a book whose PDF names no language. */
    lang1Tag?: string | null;
    /** The email of the account that uploaded it (its `uploader`, a user of Parse's `_User`
     * class). Left out, the record names no uploader. */
    uploader?: string;
    /** Any other fields of the record, as Parse sends them, such as `inCirculation: false`. */
    fields?: Record<string, unknown>;
}

// Every uploader that a book names, by email, as a record of Parse's _User class.
const everyUser = new Map<string, ParseRecord>();

function userPointer(email: string) {
    let user = everyUser.get(email);
    if (!user) {
        user = {
            objectId: newObjectId("U"),
            username: email,
            email,
            createdAt: "2025-01-01T00:00:00.000Z",
            updatedAt: "2025-01-01T00:00:00.000Z",
        };
        everyUser.set(email, user);
    }
    return { __type: "Pointer", className: "_User", objectId: user.objectId };
}

let lastCreatedAt = Date.UTC(2025, 0, 1);

/**
 * A book, with its Parse record's fields: harvested (with a BloomPUB, `hasBloomPub`), in circulation,
 * not a draft. Each book is created (`createdAt`) a minute after the one made before it, so the
 * last book made is the newest.
 */
export function fakeBook(options: FakeBookOptions): FakeBook {
    const objectId = newObjectId("B");
    const languages = options.languages ?? [];
    const titles =
        options.titles ??
        (options.title && languages.length
            ? { [languages[0].isoCode]: options.title }
            : {});
    const title =
        options.title ?? Object.values(titles)[0] ?? `Fake book ${objectId}`;
    lastCreatedAt += 60_000;
    const createdAt = new Date(lastCreatedAt).toISOString();
    const lang1Tag =
        options.lang1Tag === undefined
            ? languages[0]?.isoCode
            : options.lang1Tag;
    return {
        objectId,
        title,
        allTitles: JSON.stringify(titles),
        // A folder in dev's upload bucket that names the book; nothing is there.
        baseUrl: `https://s3.amazonaws.com/BloomLibraryBooks-Sandbox/${kFakeBooksS3Folder}%2f${objectId}%2f${encodeURIComponent(
            title
        ).replace(/%20/g, "+")}%2f`,
        langPointers: languages.map((l) => ({
            __type: "Pointer",
            className: "language",
            objectId: l.objectId,
        })),
        tags: options.tags ?? [],
        features: options.features ?? [],
        inCirculation: true,
        draft: false,
        rebrand: false,
        harvestState: "Done",
        hasBloomPub: true,
        createdAt,
        updatedAt: createdAt,
        lastUploaded: { __type: "Date", iso: createdAt },
        harvestStartedAt: { __type: "Date", iso: createdAt },
        ...(options.uploader
            ? { uploader: userPointer(options.uploader) }
            : {}),
        pageCount: options.pageCount ?? 8,
        edition: options.edition,
        bookHashFromImages:
            options.bookHashFromImages ?? `fake-images-${objectId}`,
        phashOfFirstContentImage: `fake-phash-${objectId}`,
        show: {
            readOnline: { harvester: true },
            bloomReader: { harvester: true },
            pdf: lang1Tag ? { langTag: lang1Tag } : {},
        },
        ...options.fields,
    };
}

/** The layouts a collection can have, as Contentful's `collectionLayout` entries name them. */
const kLayoutNames = [
    "by-language",
    "by-language-cards",
    "by-language-cards/by-topic",
    "by-language-cards/by-level",
    "by-topic",
    "by-level",
    "all-books",
    "no-books",
    "row-of-icon-cards",
    "row-of-cards-with-just-labels",
    "row-of-cards-with-just-labels-and-book-count",
    "row-of-story-cards",
    "button-row",
] as const;
export type CollectionLayoutName = typeof kLayoutNames[number];

export interface FakeCollectionOptions {
    urlKey: string;
    /** Its name. Left out, its urlKey. */
    label?: string;
    layout: CollectionLayoutName;
    /** Its filter, as written in Contentful (e.g. `{ tag: "bookshelf:x" }` or `{ feature: "motion" }`). */
    filter?: Record<string, unknown>;
    /** How each row orders its books (Contentful's `bookSortOrder`). */
    bookSortOrder?: BookOrderingScheme;
    /** Its child collections, in the order that Contentful lists them. Each must be in the
     * library too. */
    childCollections?: ContentfulItem[];
    /** Its banner (made with fakeBanner), which must be in the library too. Left out, the
     * default banner for its kind of collection. */
    banner?: ContentfulItem;
    /** Any other fields of the entry, as Contentful sends them. */
    fields?: Record<string, unknown>;
}

/** A collection: an entry of Contentful's `collection` content type, with the default banner. */
export function fakeCollection(options: FakeCollectionOptions): ContentfulItem {
    return contentfulEntry(newObjectId("C"), "collection", {
        urlKey: options.urlKey,
        label: options.label ?? options.urlKey,
        layout: link("Entry", layoutEntryId(options.layout)),
        ...(options.filter ? { filter: options.filter } : {}),
        ...(options.bookSortOrder
            ? { bookSortOrder: options.bookSortOrder }
            : {}),
        ...(options.childCollections
            ? {
                  childCollections: options.childCollections.map((child) =>
                      link("Entry", child.sys.id)
                  ),
              }
            : {}),
        ...(options.banner
            ? { banner: link("Entry", options.banner.sys.id) }
            : {}),
        ...options.fields,
    });
}

/** A picture of the fake Contentful space, as a banner links it: its description, as Contentful
 * editors write it, holds the alternative text, then "Credits:" and the credits. */
export interface FakePictureOptions {
    /** The picture's file name, which ends its address. */
    fileName: string;
    altText?: string;
    credits?: string;
}

/** The host and folder of every fake picture's address; the fake answers each with a placeholder. */
export const kFakeContentfulImagesFolder = "//images.ctfassets.net/fake-space/";

// Every picture that a banner links to, by its id, so that the space holds it.
const everyAsset = new Map<string, ContentfulItem>();

function fakePicture(options: FakePictureOptions): ContentfulLink {
    const id = newObjectId("A");
    const description = [
        options.altText ?? "",
        options.credits ? `Credits: ${options.credits}` : "",
    ]
        .filter((part) => part)
        .join(" ");
    const asset = contentfulItem(id, "Asset", undefined, {
        title: options.fileName,
        ...(description ? { description } : {}),
        file: {
            url: `${kFakeContentfulImagesFolder}${id}/fake/${options.fileName}`,
            fileName: options.fileName,
            contentType: "image/png",
            details: { size: 100, image: { width: 1, height: 1 } },
        },
    });
    everyAsset.set(id, asset);
    return link("Asset", id);
}

/** A banner: an entry of Contentful's `pageBanner` content type, which a collection names with
 * fakeCollection's `banner`. It shows its title, its description (markdown), its background
 * picture with the picture's credits, and its logo. */
export function fakeBanner(options: {
    title: string;
    description?: string;
    backgroundImage?: FakePictureOptions;
    logo?: FakePictureOptions;
}): ContentfulItem {
    return contentfulEntry(newObjectId("P"), "pageBanner", {
        title: options.title,
        hideTitle: false,
        localization: "No",
        ...(options.description ? { description: options.description } : {}),
        ...(options.backgroundImage
            ? { backgroundImage: fakePicture(options.backgroundImage) }
            : {}),
        ...(options.logo ? { logo: fakePicture(options.logo) } : {}),
    });
}

/** A page of the site's own content (`/page/.../<urlKey>`): an entry of Contentful's `page` content
 * type, with its title and its body in markdown. */
export function fakeContentfulPage(options: {
    urlKey: string;
    label: string;
    /** The page's text in Markdown, which the site shows when the page has it. */
    markdownBody?: string;
    /** The page's text as Contentful's rich text, which the site shows when it has no Markdown. */
    body?: FakeRichText;
    /** When true, the site does not show the label as the page's heading. */
    hideTitle?: boolean;
}): ContentfulItem {
    return contentfulEntry(newObjectId("G"), "page", { ...options });
}

/** A document of Contentful's rich text, as a page's `body` holds it. */
export interface FakeRichText {
    nodeType: "document";
    data: Record<string, never>;
    content: unknown[];
}

/**
 * A rich text document of one heading (level 2) and the paragraphs that follow it, in
 * Contentful's own format.
 */
export function fakeRichText(
    heading: string,
    paragraphs: string[]
): FakeRichText {
    const text = (value: string) => ({
        nodeType: "text",
        value,
        marks: [],
        data: {},
    });
    return {
        nodeType: "document",
        data: {},
        content: [
            { nodeType: "heading-2", data: {}, content: [text(heading)] },
            ...paragraphs.map((p) => ({
                nodeType: "paragraph",
                data: {},
                content: [text(p)],
            })),
        ],
    };
}

/**
 * The settings that let the sites of one domain embed collections of the library: an entry of
 * Contentful's `domainEmbeddingSettings` content type. A site names its domain in the frame's
 * address (`?bl-domain=<domain>`). `collectionUrlKeys` lists the collections that it may show, as
 * patterns separated by commas, in which "*" stands for any text; left out, it may show any.
 */
export function fakeDomainEmbeddingSettings(options: {
    domain: string;
    collectionUrlKeys?: string;
}): ContentfulItem {
    return contentfulEntry(newObjectId("D"), "domainEmbeddingSettings", {
        domain: options.domain,
        ...(options.collectionUrlKeys
            ? { collectionUrlKeys: options.collectionUrlKeys }
            : {}),
    });
}

/**
 * The older settings that let any site embed one collection: an entry of Contentful's
 * `embeddingSettings` content type, whose urlKey is "embed-" and the urlKey of the collection that
 * the frame's address names. Left out, `urlKey` is "embed-" and the urlKey of `collection`.
 */
export function fakeEmbeddingSettings(options: {
    collection: ContentfulItem;
    enabled: boolean;
    urlKey?: string;
}): ContentfulItem {
    return contentfulEntry(newObjectId("E"), "embeddingSettings", {
        urlKey: options.urlKey ?? `embed-${options.collection.fields.urlKey}`,
        enabled: options.enabled,
        collection: link("Entry", options.collection.sys.id),
    });
}

function link(linkType: "Entry" | "Asset", id: string): ContentfulLink {
    return { sys: { type: "Link", linkType, id } };
}

function layoutEntryId(name: string): string {
    return `fake-layout-${name.replace(/\//g, "-")}`;
}

function contentfulEntry(
    id: string,
    contentType: string,
    fields: Record<string, unknown>
): ContentfulItem {
    return contentfulItem(id, "Entry", contentType, fields);
}

function contentfulItem(
    id: string,
    type: "Entry" | "Asset",
    contentType: string | undefined,
    fields: Record<string, unknown>
): ContentfulItem {
    return {
        metadata: { tags: [], concepts: [] },
        sys: {
            space: {
                sys: { type: "Link", linkType: "Space", id: "fake-space" },
            },
            id,
            type,
            createdAt: "2025-01-01T00:00:00.000Z",
            updatedAt: "2025-01-01T00:00:00.000Z",
            environment: {
                sys: { id: "master", type: "Link", linkType: "Environment" },
            },
            publishedVersion: 1,
            revision: 1,
            ...(contentType
                ? {
                      contentType: {
                          sys: {
                              type: "Link",
                              linkType: "ContentType",
                              id: contentType,
                          },
                      },
                  }
                : {}),
            locale: "en-US",
        },
        fields,
    };
}

// The banners that convertContentfulCollectionToICollection gives a collection that names none,
// by their ids in the real space: for a language collection, a topic collection, and any other.
const kDefaultBannerIds = [
    "7v95c68TL9uJBe4pP5KTN0",
    "7E1IHa5mYvLLSToJYh5vfW",
    "Qm03fkNd1PWGX3KGxaZ2v",
];

/** The entries every fake space holds whatever the test declares: the layouts and default banners. */
function standardEntries(): ContentfulItem[] {
    return [
        ...kLayoutNames.map((name) =>
            contentfulEntry(layoutEntryId(name), "collectionLayout", { name })
        ),
        ...kDefaultBannerIds.map((id) =>
            contentfulEntry(id, "pageBanner", {
                title: "[Default Banner]",
                localization: "No",
                hideTitle: false,
            })
        ),
    ];
}

/** The Contentful space for the declared data. */
export function buildContentfulSpace(data: FakeLibraryData): ContentfulSpace {
    return {
        entries: [
            ...standardEntries(),
            ...(data.collections ?? []),
            ...(data.embeddingSettings ?? []),
        ],
        assets: [...everyAsset.values()],
    };
}

/**
 * The Parse classes for the declared data: the books; the languages that the books are in; the tags, which are every tag of a book, as the real server's tag table holds; the users who uploaded the books; and the groups of related books.
 */
export function buildParseDatabase(data: FakeLibraryData): ParseDatabase {
    const books = data.books ?? [];
    // Each language that a book is in, with the number of books in it.
    const usage = new Map<string, number>();
    for (const book of books)
        for (const p of book.langPointers as { objectId: string }[])
            usage.set(p.objectId, (usage.get(p.objectId) ?? 0) + 1);
    const languages = [...usage.keys()].map((id) => everyLanguage.get(id)!);
    const languageRecords: ParseRecord[] = languages.map((l) => ({
        createdAt: "2025-01-01T00:00:00.000Z",
        updatedAt: "2025-01-01T00:00:00.000Z",
        ...l,
        usageCount: l.usageCount ?? usage.get(l.objectId) ?? 0,
    }));
    const tagNames = [
        ...new Set(books.flatMap((b) => b.tags as string[])),
    ].sort();
    const tags: ParseRecord[] = tagNames.map((name, i) => ({
        objectId: `T${i.toString().padStart(9, "0")}`,
        name,
        createdAt: "2025-01-01T00:00:00.000Z",
        updatedAt: "2025-01-01T00:00:00.000Z",
    }));
    // The users that the books name as their uploaders.
    const uploaderIds = new Set(
        books.map(
            (b) => (b.uploader as { objectId?: string } | undefined)?.objectId
        )
    );
    const users = [...everyUser.values()].filter((u) =>
        uploaderIds.has(u.objectId)
    );
    // A book's page asks which books are related to it (the relatedBooks class).
    const relatedBooks: ParseRecord[] = (data.relatedBooks ?? []).map(
        (group, i) => ({
            objectId: `R${i.toString().padStart(9, "0")}`,
            books: group.map((b) => ({
                __type: "Pointer",
                className: "books",
                objectId: b.objectId,
            })),
            createdAt: "2025-01-01T00:00:00.000Z",
            updatedAt: "2025-01-01T00:00:00.000Z",
        })
    );
    return {
        books,
        language: languageRecords,
        tag: tags,
        relatedBooks,
        _User: users,
    };
}
