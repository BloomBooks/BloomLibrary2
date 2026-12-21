// Keeps each answer of the Bloom API's reading statistics for as long as the page is loaded, so that
// the same question is sent to the server once per page load. A stats request can take the server
// a minute or more, and the stats page asks the same question again whenever the user comes back to
// a screen, and from more than one screen (Book Statistics and Comprehension Questions both ask for
// per-book stats). Two callers that ask the same question at the same time share one request.
// A request that fails is not kept, so asking again sends it again.

// For each question asked: its request, and its answer once that has arrived.
const asked = new Map<
    string,
    { request: Promise<unknown>; answer?: unknown }
>();

/**
 * The key that says which question a stats request asks: the endpoint and the filter that it sends.
 * The session token that a signed-in user's Parse query carries is left out, because the answer
 * does not depend on who asks, and the token arrives part way through loading a page.
 */
export function makeStatsRequestKey(url: string, filter: unknown): string {
    const clone =
        filter === undefined ? undefined : JSON.parse(JSON.stringify(filter));
    const headers = clone?.parseDBQuery?.options?.headers;
    if (headers) {
        delete headers["X-Parse-Session-Token"];
    }
    return url + JSON.stringify(clone);
}

/** The answer already received for the question `key`, if any. */
export function getStatsAnswer<T>(key: string): T | undefined {
    return asked.get(key)?.answer as T | undefined;
}

/**
 * The answer to the question `key`. If it has been asked already in this page load, this is that
 * request's answer (or the request that is still under way); otherwise `send` asks the server.
 */
export function requestStatsOnce<T>(
    key: string,
    send: () => Promise<T>
): Promise<T> {
    const existing = asked.get(key);
    if (existing) {
        return existing.request as Promise<T>;
    }
    const entry: { request: Promise<T>; answer?: T } = { request: send() };
    asked.set(key, entry);
    entry.request.then(
        (answer) => {
            entry.answer = answer;
        },
        () => {
            if (asked.get(key) === entry) {
                asked.delete(key);
            }
        }
    );
    return entry.request;
}

/** Forget every answer. For tests. */
export function forgetAllStatsAnswers(): void {
    asked.clear();
}
