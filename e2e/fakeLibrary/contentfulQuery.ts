// Answering a query of Contentful's Content Delivery API (`.../entries?...`) from entries held in
// memory, as the fake library's Contentful.
//
// The answer has Contentful's own format, copied from real answers: the entries that match, and
// in `includes` every entry and asset that they link to, down to the query's `include` depth. So
// the site's Contentful client resolves the links itself, and the site's code
// (convertContentfulCollectionToICollection and the rest) runs on it unchanged.
//
// It supports the query parameters that the site sends; a query with any other throws a
// ContentfulQueryError that names it.

/** A link from one entry's field to another entry or an asset. */
export interface ContentfulLink {
    sys: { type: "Link"; linkType: "Entry" | "Asset"; id: string };
}

/** An entry or an asset, as Contentful sends it. */
export interface ContentfulItem {
    metadata: { tags: unknown[]; concepts: unknown[] };
    sys: {
        id: string;
        type: "Entry" | "Asset";
        contentType?: {
            sys: { type: "Link"; linkType: "ContentType"; id: string };
        };
        locale?: string;
        [field: string]: unknown;
    };
    fields: Record<string, unknown>;
}

/** The entries and assets of the fake Contentful space. */
export interface ContentfulSpace {
    entries: ContentfulItem[];
    assets: ContentfulItem[];
}

/** A query that the fake cannot answer, with the reason. */
export class ContentfulQueryError extends Error {}

interface ContentfulEntriesAnswer {
    sys: { type: "Array" };
    total: number;
    skip: number;
    limit: number;
    items: ContentfulItem[];
    includes?: { Entry?: ContentfulItem[]; Asset?: ContentfulItem[] };
}

/** Contentful's limit on `include`, the depth of linked items that it sends. */
const kMaxIncludeDepth = 10;

/** Answer a query of the entries endpoint, given as its address's parameters. */
export function runContentfulEntriesQuery(
    space: ContentfulSpace,
    params: URLSearchParams
): ContentfulEntriesAnswer {
    let entries = space.entries;
    let include = 1;
    let limit = 100;
    let skip = 0;
    let select: string[] | undefined;
    let locale = "en-US";
    for (const [name, value] of params) {
        if (name === "access_token") continue;
        else if (name === "include")
            include = Math.min(Number(value), kMaxIncludeDepth);
        else if (name === "limit") limit = Number(value);
        else if (name === "skip") skip = Number(value);
        else if (name === "locale") locale = value;
        else if (name === "select")
            select = value.split(",").map((s) => s.trim());
        else if (name === "content_type")
            entries = entries.filter(
                (e) => e.sys.contentType?.sys.id === value
            );
        else entries = entries.filter(filterFor(name, value));
    }

    const items = entries
        .slice(skip, skip + limit)
        .map((e) => withLocale(selectFields(e, select), locale));
    const answer: ContentfulEntriesAnswer = {
        sys: { type: "Array" },
        total: entries.length,
        skip,
        limit,
        items,
    };
    const linked = collectLinkedItems(space, items, include);
    if (linked.entries.length || linked.assets.length) {
        answer.includes = {};
        if (linked.entries.length)
            answer.includes.Entry = linked.entries.map((e) =>
                withLocale(e, locale)
            );
        if (linked.assets.length)
            answer.includes.Asset = linked.assets.map((a) =>
                withLocale(a, locale)
            );
    }
    return answer;
}

/** The filter for one parameter such as `sys.id`, `fields.urlKey` or `fields.urlKey[in]`. */
function filterFor(
    name: string,
    value: string
): (entry: ContentfulItem) => boolean {
    const match = /^(sys|fields)\.([A-Za-z0-9_]+)(\[in\])?$/.exec(name);
    if (!match)
        throw new ContentfulQueryError(
            `The fake Contentful does not support the query parameter "${name}".`
        );
    const [, part, field, inOperator] = match;
    const wanted = inOperator ? value.split(",") : [value];
    return (entry) => {
        const actual = part === "sys" ? entry.sys[field] : entry.fields[field];
        return wanted.includes(String(actual));
    };
}

/** The entry with only the fields and sys properties that `select` names (all when no select). */
function selectFields(
    entry: ContentfulItem,
    select: string[] | undefined
): ContentfulItem {
    if (!select || select.includes("fields")) return entry;
    const pick = (prefix: string, from: Record<string, unknown>) =>
        Object.fromEntries(
            Object.entries(from).filter(([k]) =>
                select.includes(`${prefix}.${k}`)
            )
        );
    return {
        ...entry,
        sys: select.includes("sys")
            ? entry.sys
            : (pick("sys", entry.sys) as ContentfulItem["sys"]),
        fields: pick("fields", entry.fields),
    };
}

function withLocale(item: ContentfulItem, locale: string): ContentfulItem {
    // An item that `select` stripped of its sys.locale stays without it, as in Contentful's answer.
    if (!("locale" in item.sys)) return item;
    return { ...item, sys: { ...item.sys, locale } };
}

/** Every entry and asset that `items` link to, following links `depth` levels deep. */
function collectLinkedItems(
    space: ContentfulSpace,
    items: ContentfulItem[],
    depth: number
): { entries: ContentfulItem[]; assets: ContentfulItem[] } {
    const entries = new Map<string, ContentfulItem>();
    const assets = new Map<string, ContentfulItem>();
    const topIds = new Set(items.map((i) => i.sys.id));
    let frontier = items;
    for (let level = 0; level < depth && frontier.length; level++) {
        const next: ContentfulItem[] = [];
        for (const item of frontier)
            for (const link of linksIn(item.fields)) {
                const { linkType, id } = link.sys;
                const store = linkType === "Asset" ? assets : entries;
                if (store.has(id) || (linkType === "Entry" && topIds.has(id)))
                    continue;
                const target = (linkType === "Asset"
                    ? space.assets
                    : space.entries
                ).find((t) => t.sys.id === id);
                // Contentful leaves out a link to an unpublished or missing item.
                if (!target) continue;
                store.set(id, target);
                next.push(target);
            }
        frontier = next;
    }
    return { entries: [...entries.values()], assets: [...assets.values()] };
}

function linksIn(value: unknown): ContentfulLink[] {
    if (Array.isArray(value)) return value.flatMap(linksIn);
    if (typeof value !== "object" || value === null) return [];
    const sys = (value as { sys?: { type?: string } }).sys;
    if (sys?.type === "Link") return [value as ContentfulLink];
    return Object.values(value).flatMap(linksIn);
}
