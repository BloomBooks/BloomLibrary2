import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { BrowserContext } from "@playwright/test";
import { getHarvesterBaseUrlFromBaseUrl } from "../../src/model/BookUrlUtils";

// Giving the browser the harvested files of a test book that is kept in this repository
// (e2e/testBooks), in place of files on S3.
//
// A book that a test makes on dev (helpers/devBooks.ts) can name a folder on S3 that holds
// nothing, with `testBookBaseUrl`. The site works out where the harvester put the book's files from
// that address (getHarvesterBaseUrlFromBaseUrl in src/model/BookUrlUtils.ts), and READ asks for
// them there; `serveTestBook` answers those requests from the test book's folder. Everything else,
// the site's own code and bloom-player's included, runs as it does for any book.

const kTestBooksFolder = fileURLToPath(
    new URL("../testBooks", import.meta.url)
);

/** The folder name, within the sandbox buckets, of the books that tests make with these files. */
const kTestBooksS3Folder = "bloomlibrary2-e2e";

/**
 * The `baseUrl` of a made book whose files `serveTestBook` gives: a folder in dev's upload bucket
 * that holds nothing.
 */
export function testBookBaseUrl(bookInstanceId: string): string {
    return `https://s3.amazonaws.com/BloomLibraryBooks-Sandbox/${kTestBooksS3Folder}%2f${bookInstanceId}%2fTest+Book%2f`;
}

/**
 * The `show` field of a made book whose files `serveTestBook` gives: the harvester made the files
 * that READ uses, and nothing else.
 */
export const kTestBookShow = { readOnline: { harvester: true } };

/** Where the site looks for the harvested files of a book whose baseUrl is testBookBaseUrl(id). */
function harvestedFolderUrl(bookInstanceId: string): string {
    return getHarvesterBaseUrlFromBaseUrl(
        testBookBaseUrl(bookInstanceId),
        false
    )!;
}

export interface TestBook {
    /** The made book's bookInstanceId, which its testBookBaseUrl names. */
    bookInstanceId: string;
    /** The test book's folder in e2e/testBooks. */
    folder: string;
    title: string;
    /** Text to put in place of `{{name}}` in the book's index.htm. */
    replacements?: Record<string, string>;
}

/**
 * Answer the browser's requests for the harvested files of `book` from its folder in e2e/testBooks:
 * its `bloomdigital/index.htm`, and a `bloomdigital/meta.json` that gives bloom-player its
 * bookInstanceId and title. Other files (stylesheets, thumbnails) are answered "not found", as for
 * a book that lacks them.
 */
export async function serveTestBook(
    context: BrowserContext,
    book: TestBook
): Promise<void> {
    const folderUrl = harvestedFolderUrl(book.bookInstanceId);
    let html = readFileSync(
        path.join(kTestBooksFolder, book.folder, "index.htm"),
        "utf8"
    );
    for (const [name, value] of Object.entries(book.replacements ?? {}))
        html = html.split(`{{${name}}}`).join(value);
    const metaJson = JSON.stringify({
        bookInstanceId: book.bookInstanceId,
        title: book.title,
        allTitles: JSON.stringify({ en: book.title }),
        bloomdVersion: 1,
    });
    // bloom-player reads the files from another host than the page's, so each answer allows that.
    const headers = { "Access-Control-Allow-Origin": "*" };
    await context.route(
        (url) => url.toString().startsWith(folderUrl),
        async (route) => {
            const file = decodeURIComponent(
                route.request().url().substring(folderUrl.length).split("?")[0]
            );
            if (file === "bloomdigital/index.htm")
                await route.fulfill({
                    body: html,
                    contentType: "text/html; charset=utf-8",
                    headers,
                });
            else if (file === "bloomdigital/meta.json")
                await route.fulfill({
                    body: metaJson,
                    contentType: "application/json",
                    headers,
                });
            else await route.fulfill({ status: 404, headers });
        }
    );
}
