import type { Page } from "@playwright/test";
import { DataSource } from "../../src/connection/DataSource";
import { createParseConnection } from "../../src/connection/ParseConnectionConfig";

// Writes that a test of the fake library sends from the page itself, the way the site's own code
// sends a change of a book, to see what the fake does with a write that the site did not make.

/** A change of one book that the page sends to a Parse server. */
export interface BookChangeRequest {
    /** The Parse server's host; dev's, which the fake stands in for, unless given. */
    host?: string;
    objectId: string;
    fields: Record<string, unknown>;
    /** The session token that the request carries, as a signed-in user's request does. */
    sessionToken?: string;
}

/** What became of the request in the page: the server's answer, or the error when none came. */
export type BookChangeOutcome =
    | { status: number; error?: undefined }
    | { status?: undefined; error: string };

/** The address of `request`'s book on its Parse server. */
export function bookChangeUrl(request: BookChangeRequest): string {
    const url = new URL(
        `${createParseConnection(DataSource.Dev).url}classes/books/${
            request.objectId
        }`
    );
    if (request.host) url.host = request.host;
    return url.href;
}

/**
 * Send `request` from the page as the site sends a change of a book: a PUT of the book's record,
 * with the site's Parse application id and the session token. Returns what became of it.
 */
export async function sendBookChangeFromPage(
    page: Page,
    request: BookChangeRequest
): Promise<BookChangeOutcome> {
    const headers: Record<string, string> = {
        ...createParseConnection(DataSource.Dev).headers,
        ...(request.sessionToken
            ? { "X-Parse-Session-Token": request.sessionToken }
            : {}),
    };
    return page.evaluate(
        async ({ url, headers, body }) => {
            try {
                const response = await fetch(url, {
                    method: "PUT",
                    headers,
                    body,
                });
                return { status: response.status };
            } catch (error) {
                return { error: String(error) };
            }
        },
        {
            url: bookChangeUrl(request),
            headers,
            body: JSON.stringify(request.fields),
        }
    );
}
