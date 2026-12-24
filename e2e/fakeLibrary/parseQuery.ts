// Answering a Parse REST query from records held in memory, as the fake library's Parse server.
//
// The site asks Parse for books, languages and tags with queries whose `where` clause uses
// MongoDB-style operators. This module applies such a query to the records that a test declared,
// so that a page's book query, its count query and the language list all agree with one another,
// whatever the page asks. It supports the operators that the site sends; a query with any other
// operator throws a ParseQueryError that names it, so that a test meeting one fails and says what
// to add here, rather than getting a wrong answer.
//
// Records are kept as the Parse server sends them: dates as {__type: "Date", iso}, and a pointer to
// another record as {__type: "Pointer", className, objectId}.

/** One record of a Parse class, as the server sends it. */
export type ParseRecord = { objectId: string; [field: string]: unknown };

/** The records of each class, by class name ("books", "language", "tag"). */
export type ParseDatabase = Record<string, ParseRecord[]>;

/** A query's parameters, from the request's address or its POST body. */
export interface ParseQueryParams {
    where?: Record<string, unknown>;
    keys?: string;
    include?: string;
    order?: string;
    limit?: number;
    skip?: number;
    count?: number | boolean;
}

/** A query that the fake cannot answer, with the reason. */
export class ParseQueryError extends Error {}

/** What the Parse server answers a query with. */
interface ParseQueryAnswer {
    results: ParseRecord[];
    count?: number;
}

/** The limit Parse applies when a query gives none. */
const kParseDefaultLimit = 100;

// Fields that Parse returns whatever `keys` asks for.
const kAlwaysReturnedFields = ["objectId", "createdAt", "updatedAt"];

/** Answer `params` on class `className` of `db`, as the Parse server would. */
export function runParseQuery(
    db: ParseDatabase,
    className: string,
    params: ParseQueryParams
): ParseQueryAnswer {
    const known = new Set([
        "where",
        "keys",
        "include",
        "order",
        "limit",
        "skip",
        "count",
    ]);
    for (const name of Object.keys(params))
        if (!known.has(name))
            throw new ParseQueryError(
                `The fake Parse server does not support the query parameter "${name}".`
            );

    const records = db[className] ?? [];
    const where = params.where ?? {};
    // Checked before any record is matched, since matching may never reach a condition.
    checkWhere(where);
    let matches = records.filter((r) => matchesWhere(db, r, where));
    const count = matches.length;

    if (params.order) matches = sortRecords(matches, params.order);
    const skip = Number(params.skip ?? 0);
    const limit =
        params.limit === undefined ? kParseDefaultLimit : Number(params.limit);
    matches = matches.slice(skip, skip + limit);

    const includes = (params.include ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s);
    const keys = params.keys
        ? params.keys.split(",").map((s) => s.trim())
        : undefined;
    for (const key of keys ?? [])
        if (key.startsWith("$"))
            throw new ParseQueryError(
                `The fake Parse server does not support the key "${key}" (a full-text search's score).`
            );

    const results = matches.map((record) =>
        shapeRecord(db, record, keys, includes)
    );
    return isTrue(params.count) ? { results, count } : { results };
}

function isTrue(value: unknown): boolean {
    return value === true || value === 1 || value === "1" || value === "true";
}

/**
 * The record as the query returns it: only `keys` (when given), with `includes` expanded. An
 * include is a field, or a path of fields ("books.title"), each of which Parse expands in the
 * records that the one before it brought. As the real server does, a path brings the whole record
 * of each field on it, not only the field that it ends with.
 */
function shapeRecord(
    db: ParseDatabase,
    record: ParseRecord,
    keys: string[] | undefined,
    includes: string[]
): ParseRecord {
    const result: ParseRecord = { objectId: record.objectId };
    for (const [field, value] of Object.entries(record)) {
        if (
            keys &&
            !keys.includes(field) &&
            !kAlwaysReturnedFields.includes(field)
        )
            continue;
        const nested = includesWithin(includes, field);
        result[field] = nested ? expandPointers(db, value, nested) : value;
    }
    return result;
}

/** The include paths that go on from `field`, when one of `includes` names it; else undefined. */
function includesWithin(
    includes: string[],
    field: string
): string[] | undefined {
    const onField = includes.filter(
        (path) => path === field || path.startsWith(field + ".")
    );
    if (onField.length === 0) return undefined;
    return onField
        .map((path) => path.slice(field.length + 1))
        .filter((rest) => rest);
}

function expandPointers(
    db: ParseDatabase,
    value: unknown,
    nested: string[]
): unknown {
    if (Array.isArray(value))
        return value.map((v) => expandPointers(db, v, nested));
    if (!isPointer(value)) return value;
    const target = resolvePointer(db, value);
    // Parse leaves a pointer whose record is gone as a pointer.
    return target
        ? {
              ...shapeRecord(db, target, undefined, nested),
              __type: "Object",
              className: value.className,
          }
        : value;
}

interface ParsePointer {
    __type: "Pointer";
    className: string;
    objectId: string;
}

/** Whether `value` is one of Parse's typed values, such as {__type: "Date", iso}. */
function hasParseType(value: unknown, type: string): boolean {
    return (
        typeof value === "object" &&
        value !== null &&
        (value as { __type?: string }).__type === type
    );
}

function isPointer(value: unknown): value is ParsePointer {
    return hasParseType(value, "Pointer");
}

function resolvePointer(
    db: ParseDatabase,
    pointer: ParsePointer
): ParseRecord | undefined {
    return (db[pointer.className] ?? []).find(
        (r) => r.objectId === pointer.objectId
    );
}

function matchesWhere(
    db: ParseDatabase,
    record: ParseRecord,
    where: Record<string, unknown>
): boolean {
    return Object.entries(where).every(([key, condition]) => {
        if (key === "$or")
            return list<Record<string, unknown>>(key, condition).some((w) =>
                matchesWhere(db, record, w)
            );
        if (key === "$and")
            return list<Record<string, unknown>>(key, condition).every((w) =>
                matchesWhere(db, record, w)
            );
        return matchesField(db, record[key], condition, key);
    });
}

/** Whether a record's field, `value`, meets `condition`, a value or an object of operators. */
function matchesField(
    db: ParseDatabase,
    value: unknown,
    condition: unknown,
    field: string
): boolean {
    if (!isOperatorObject(condition)) return equalsOrContains(value, condition);
    return Object.entries(condition).every(([operator, operand]) =>
        kFieldOperators[operator].matches({
            db,
            value,
            operand,
            condition,
            field,
            operator,
        })
    );
}

/** What a field operator is given: the record's field `value` and the operator's `operand`. */
interface OperatorUse {
    db: ParseDatabase;
    value: unknown;
    operand: unknown;
    condition: Record<string, unknown>;
    field: string;
    operator: string;
}

/**
 * The operators of a field condition that the fake supports: how each matches a field, and, for
 * one that holds further conditions, how to check those before any record is matched.
 */
const kFieldOperators: Record<
    string,
    {
        matches: (use: OperatorUse) => boolean;
        check?: (operand: unknown, field: string, operator: string) => void;
    }
> = {
    $eq: { matches: (u) => equalsOrContains(u.value, u.operand) },
    $ne: { matches: (u) => !equalsOrContains(u.value, u.operand) },
    $in: {
        matches: (u) =>
            list(u.operator, u.operand).some((o) =>
                equalsOrContains(u.value, o)
            ),
    },
    $nin: {
        matches: (u) =>
            !list(u.operator, u.operand).some((o) =>
                equalsOrContains(u.value, o)
            ),
    },
    // An element may itself be a condition: the site sends
    // {$all: [{$regex: "^list:Bible"}, "topic:Health"]} for a tag with a wildcard.
    $all: {
        matches: (u) =>
            list(u.operator, u.operand).every((o) =>
                isOperatorObject(o)
                    ? matchesField(u.db, u.value, o, u.field)
                    : equalsOrContains(u.value, o)
            ),
        check: (operand, field, operator) =>
            list(operator, operand).forEach((o) => checkCondition(o, field)),
    },
    $exists: { matches: (u) => (u.value !== undefined) === !!u.operand },
    $gt: { matches: (u) => compareRange(u.value, "$gt", u.operand) },
    $gte: { matches: (u) => compareRange(u.value, "$gte", u.operand) },
    $lt: { matches: (u) => compareRange(u.value, "$lt", u.operand) },
    $lte: { matches: (u) => compareRange(u.value, "$lte", u.operand) },
    $regex: {
        matches: (u) => {
            const options = (u.condition as { $options?: string }).$options;
            const regex = new RegExp(
                translateRegex(String(u.operand)),
                options ?? ""
            );
            return valuesOf(u.value).some(
                (v) => typeof v === "string" && regex.test(v)
            );
        },
    },
    $options: { matches: () => true }, // used by $regex
    $inQuery: {
        matches: (u) => matchesInQuery(u.db, u.value, u.operand),
        check: (operand) => {
            const inner = operand as {
                where?: Record<string, unknown>;
                className?: string;
            };
            if (!inner.className)
                throw new ParseQueryError("$inQuery must name a className.");
            checkWhere(inner.where ?? {});
        },
    },
};

/** Throw a ParseQueryError naming the first operator in `where` that the fake does not support. */
function checkWhere(where: Record<string, unknown>): void {
    for (const [key, condition] of Object.entries(where)) {
        if (key === "$or" || key === "$and")
            list<Record<string, unknown>>(key, condition).forEach(checkWhere);
        else if (key.startsWith("$"))
            throw new ParseQueryError(
                `The fake Parse server does not support the operator "${key}" at the top of a where clause.`
            );
        else checkCondition(condition, key);
    }
}

function checkCondition(condition: unknown, field: string): void {
    if (!isOperatorObject(condition)) return;
    for (const [operator, operand] of Object.entries(condition)) {
        const spec = Object.prototype.hasOwnProperty.call(
            kFieldOperators,
            operator
        )
            ? kFieldOperators[operator]
            : undefined;
        if (!spec)
            throw new ParseQueryError(
                `The fake Parse server does not support the operator "${operator}" (on the field "${field}").`
            );
        spec.check?.(operand, field, operator);
    }
}

function isOperatorObject(
    condition: unknown
): condition is Record<string, unknown> {
    return (
        typeof condition === "object" &&
        condition !== null &&
        !Array.isArray(condition) &&
        Object.keys(condition).some((k) => k.startsWith("$"))
    );
}

function list<T = unknown>(operator: string, operand: unknown): T[] {
    if (!Array.isArray(operand))
        throw new ParseQueryError(`${operator} must be given a list.`);
    return operand as T[];
}

/** An array field's elements, or the one value of any other field. */
function valuesOf(value: unknown): unknown[] {
    return Array.isArray(value) ? value : [value];
}

/** As MongoDB compares: a field equals the value, or the field is a list that holds it. */
function equalsOrContains(value: unknown, wanted: unknown): boolean {
    if (sameValue(value, wanted)) return true;
    return Array.isArray(value) && value.some((v) => sameValue(v, wanted));
}

function sameValue(a: unknown, b: unknown): boolean {
    if (isPointer(a) && isPointer(b)) return a.objectId === b.objectId;
    if (isDate(a) || isDate(b)) return comparable(a) === comparable(b);
    return JSON.stringify(a) === JSON.stringify(b);
}

function isDate(value: unknown): value is { __type: "Date"; iso: string } {
    return hasParseType(value, "Date");
}

/** A value that sorts and compares as Parse does: a date by its time, anything else as it is. */
function comparable(value: unknown): unknown {
    return isDate(value) ? value.iso : value;
}

function compareRange(
    value: unknown,
    operator: string,
    operand: unknown
): boolean {
    if (value === undefined || value === null) return false;
    const a = comparable(value) as number | string;
    const b = comparable(operand) as number | string;
    switch (operator) {
        case "$gt":
            return a > b;
        case "$gte":
            return a >= b;
        case "$lt":
            return a < b;
        default:
            return a <= b;
    }
}

/** The pointer (or list of pointers) `value` points to a record that the inner query finds. */
function matchesInQuery(
    db: ParseDatabase,
    value: unknown,
    operand: unknown
): boolean {
    // checkWhere made sure that it names a className.
    const inner = operand as {
        where?: Record<string, unknown>;
        className: string;
    };
    return valuesOf(value).some((v) => {
        if (!isPointer(v) || v.className !== inner.className) return false;
        const target = resolvePointer(db, v);
        return !!target && matchesWhere(db, target, inner.where ?? {});
    });
}

// Parse lets a regex quote a literal with \Q...\E, which JavaScript's RegExp lacks.
function translateRegex(source: string): string {
    return source.replace(/\\Q([\s\S]*?)(?:\\E|$)/g, (_m, literal: string) =>
        literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    );
}

/** Sort by Parse's `order`: field names separated by commas, each with "-" for descending. */
function sortRecords(records: ParseRecord[], order: string): ParseRecord[] {
    const fields = order.split(",").map((f) => f.trim());
    for (const f of fields)
        if (f.replace(/^-/, "").startsWith("$"))
            throw new ParseQueryError(
                `The fake Parse server does not support ordering by "${f}".`
            );
    return [...records].sort((a, b) => {
        for (const f of fields) {
            const descending = f.startsWith("-");
            const name = descending ? f.slice(1) : f;
            const x = comparable(a[name]) as number | string | undefined;
            const y = comparable(b[name]) as number | string | undefined;
            if (x === y) continue;
            // As in MongoDB, a missing value sorts before any other.
            const ascending =
                x === undefined ? -1 : y === undefined ? 1 : x < y ? -1 : 1;
            return descending ? -ascending : ascending;
        }
        return 0;
    });
}
