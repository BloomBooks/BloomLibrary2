// The fake library's second backend: when the site reads its books from Supabase
// (VITE_DATA_LAYER_IMPL=supabase), the books, languages, tags, uploaders and related books that a
// test declares are written into a local Supabase, and the site's requests to it go through to
// that database. Collections (Contentful), files (S3), reading statistics and anything the site
// still asks Parse are answered by the fake as before. A test declares its data the same way for
// both backends and names neither.
//
// The local Supabase is the one that `supabase start` runs from supabase/config.toml, with the
// schema of src/data-layer/test/fixtures/supabase-fixture.sql loaded. Every test starts from an
// empty database: the fake deletes every row when it is installed, and writes everything that the
// test declared so far each time the test adds more.

import type { ParseDatabase, ParseRecord } from "./parseQuery";

/** True when this run's site reads books from Supabase, so the fake writes its books there. */
export function isSupabaseRun(): boolean {
    return process.env.VITE_DATA_LAYER_IMPL === "supabase";
}

/** The local Supabase that the site reads (the default of SupabaseConnection.ts). */
export const kSupabaseUrl =
    process.env.VITE_SUPABASE_URL || "http://127.0.0.1:44321";

// The local stack's standard demo service-role key, which lets the fake write past row-level
// security. It is the same for every local Supabase and opens no real project.
const kServiceRoleKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwoQhWRjP2c4ytjBu4hqU";

// The columns of the `books` table that the fake can fill (supabase-fixture.sql), but not the
// generated tags_text, the soft-delete columns or the uploader, which the fake sets itself.
const kBookColumns = new Set([
    "id",
    "created_at",
    "updated_at",
    "all_titles",
    "analytics_bloompub_downloads",
    "analytics_epub_downloads",
    "analytics_finished_count",
    "analytics_mean_questions_correct_pct",
    "analytics_median_questions_correct_pct",
    "analytics_pdf_downloads",
    "analytics_questions_in_book_count",
    "analytics_quizzes_taken_count",
    "analytics_shell_downloads",
    "analytics_started_count",
    "authors",
    "base_url",
    "bloom_pub_version",
    "book_hash_from_images",
    "book_instance_id",
    "book_lineage",
    "book_lineage_array",
    "book_order",
    "booklet_making_is_appropriate",
    "branding_project_name",
    "copyright",
    "country",
    "credits",
    "current_tool",
    "district",
    "download_count",
    "download_source",
    "draft",
    "edition",
    "experimental",
    "features",
    "folio",
    "format_version",
    "harvest_log",
    "harvest_started_at",
    "harvest_state",
    "harvester_id",
    "harvester_major_version",
    "harvester_minor_version",
    "has_bloom_pub",
    "imported_book_source_url",
    "importer_major_version",
    "importer_minor_version",
    "importer_name",
    "in_circulation",
    "internet_limits",
    "isbn",
    "keyword_stems",
    "keywords",
    "last_uploaded",
    "leveled_reader_level",
    "librarian_note",
    "license",
    "license_notes",
    "original_publisher",
    "original_title",
    "page_count",
    "phash_of_first_content_image",
    "province",
    "publisher",
    "publisher_book_id",
    "reader_tools_available",
    "rebrand",
    "search",
    "show",
    "suitable_for_making_shells",
    "suitable_for_vernacular_library",
    "summary",
    "tags",
    "thumbnail",
    "title",
    "tools",
    "update_source",
    "upload_pending_timestamp",
]);

// Parse fields whose column name is not the plain snake_case of the field's name.
const kColumnOfField: Record<string, string> = {
    objectId: "id",
    bloomPUBVersion: "bloom_pub_version",
};

/** The fields of fake books that the fake could not put in a column, so the site on Supabase
 * never sees them. The trial's report lists them. */
export const fieldsNotLoaded = new Set<string>();

function columnOf(field: string): string {
    return (
        kColumnOfField[field] ??
        field.replace(/[A-Z]/g, (c) => "_" + c.toLowerCase())
    );
}

/** A Parse value as the Supabase column holds it: a date as its ISO time, a pointer as its id. */
function columnValue(value: unknown): unknown {
    if (value && typeof value === "object" && !Array.isArray(value)) {
        const v = value as Record<string, unknown>;
        if (v.__type === "Date") return v.iso;
        if (v.__type === "Pointer") return v.objectId;
    }
    return value;
}

/** The words that the site's free-text search on Supabase looks in (the `search` column), when the
 * book does not give its own: its titles, the values of its tags, and its keywords. */
function searchTextOf(book: ParseRecord): string {
    let titles: string[] = [];
    try {
        titles = Object.values(JSON.parse((book.allTitles as string) || "{}"));
    } catch {
        // A title that is not JSON is left out.
    }
    const tagValues = ((book.tags as string[]) ?? []).map((tag) =>
        tag.includes(":") ? tag.substring(tag.indexOf(":") + 1) : tag
    );
    return [
        book.title,
        ...titles,
        ...tagValues,
        ...((book.keywords as string[]) ?? []),
    ]
        .filter((part) => part)
        .join(" ")
        .toLowerCase();
}

function bookRow(book: ParseRecord): Record<string, unknown> {
    const row: Record<string, unknown> = {};
    for (const [field, value] of Object.entries(book)) {
        if (field === "langPointers" || value === undefined) continue;
        if (field === "uploader") {
            row.uploader_id = columnValue(value);
            continue;
        }
        const column = columnOf(field);
        if (!kBookColumns.has(column)) {
            if (!fieldsNotLoaded.has(field))
                console.log(
                    `[supabase run] the fake cannot put the book field "${field}" in a column`
                );
            fieldsNotLoaded.add(field);
            continue;
        }
        row[column] = columnValue(value);
    }
    row.lang_pointers = ((book.langPointers as ParseRecord[]) ?? []).map(
        (p) => p.objectId
    );
    if (row.search === undefined) row.search = searchTextOf(book);
    return row;
}

async function rest(
    method: "POST" | "DELETE",
    path: string,
    body?: unknown
): Promise<void> {
    const response = await fetch(`${kSupabaseUrl}/rest/v1/${path}`, {
        method,
        headers: {
            apikey: kServiceRoleKey,
            Authorization: `Bearer ${kServiceRoleKey}`,
            "Content-Type": "application/json",
            Prefer: "return=minimal",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok)
        throw new Error(
            `The local Supabase refused ${method} ${path}: ${
                response.status
            } ${await response.text()}`
        );
}

/** Insert rows that may name different columns: PostgREST takes a batch only when every row
 * names the same ones, so a column that a row leaves out is null in it. */
async function insert(table: string, rows: Record<string, unknown>[]) {
    if (rows.length === 0) return;
    const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
    await rest(
        "POST",
        table,
        rows.map((row) =>
            Object.fromEntries(columns.map((c) => [c, row[c] ?? null]))
        )
    );
}

// Children first, so that no row is left pointing at a deleted one.
const kTables = [
    ["book_languages", "book_id"],
    ["related_books", "id"],
    ["books", "id"],
    ["languages", "id"],
    ["tags", "id"],
    ["users", "id"],
] as const;

/** Make the local Supabase hold exactly the records of `db` (the fake Parse database). */
export async function loadIntoSupabase(db: ParseDatabase): Promise<void> {
    for (const [table, key] of kTables)
        await rest("DELETE", `${table}?${key}=not.is.null`);

    await insert(
        "users",
        (db._User ?? []).map((u) => ({
            id: u.objectId,
            email: u.email,
            created_at: u.createdAt,
            updated_at: u.updatedAt,
        }))
    );
    await insert(
        "languages",
        (db.language ?? []).map((l) => ({
            id: l.objectId,
            iso_code: l.isoCode,
            name: l.name,
            english_name: l.englishName,
            usage_count: l.usageCount,
            created_at: l.createdAt,
            updated_at: l.updatedAt,
        }))
    );
    await insert(
        "tags",
        (db.tag ?? []).map((t) => ({
            id: t.objectId,
            name: t.name,
            created_at: t.createdAt,
            updated_at: t.updatedAt,
        }))
    );
    const books = db.books ?? [];
    await insert("books", books.map(bookRow));
    try {
        await insert(
            "book_languages",
            books.flatMap((book) =>
                ((book.langPointers as ParseRecord[]) ?? []).map((p) => ({
                    book_id: book.objectId,
                    language_id: p.objectId,
                }))
            )
        );
    } catch (error) {
        const held = await fetch(
            `${kSupabaseUrl}/rest/v1/languages?select=id,iso_code`,
            {
                headers: {
                    apikey: kServiceRoleKey,
                    Authorization: `Bearer ${kServiceRoleKey}`,
                },
            }
        ).then((r) => r.text());
        throw new Error(
            `${error}\n    The fake sent these languages: ${JSON.stringify(
                (db.language ?? []).map((l) => [l.objectId, l.isoCode])
            )}\n    The languages table holds: ${held.slice(0, 600)}`
        );
    }
    await insert(
        "related_books",
        (db.relatedBooks ?? []).map((group) => ({
            id: group.objectId,
            book_ids: (group.books as ParseRecord[]).map((b) => b.objectId),
        }))
    );
}
