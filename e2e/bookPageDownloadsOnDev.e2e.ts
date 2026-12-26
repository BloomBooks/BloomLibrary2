import { readFileSync } from "node:fs";
import { expect, test } from "./fixtures";
import { downloadFile, openBookPageForButtons } from "./helpers/bookPage";

// The PDF, ePUB and BloomPUB icons of a book's page download the book's files from dev's own
// servers, which name each file after the book (src/components/BookDetail/DownloadsGroup.tsx,
// ArtifactHelper.ts, src/model/FsUrl.ts). The test makes a book on dev with the files of a book
// that dev's harvester processed, whose name has a space, which S3's address of the book writes as
// "+". bookPageButtons.e2e.ts checks, on the fake library, when the page offers each download.

/** The first bytes of each kind of file: a PDF's header, and the zip that an ePUB and a BloomPUB
 * are. */
const kFileStarts = { pdf: "%PDF-", epub: "PK", bloomReader: "PK" } as const;
const kExtensions = {
    pdf: "pdf",
    epub: "epub",
    bloomReader: "bloompub",
} as const;

test("each download icon downloads the book's file, named after the book with its spaces", async ({
    page,
    devBooks,
}) => {
    const filesFrom = await devBooks.findHarvestedBookWithPdf({
        spaceInName: true,
        everyDownload: true,
    });
    const book = await devBooks.make({ filesFrom });
    // The name of the book's folder, which its files are named after.
    const folder = filesFrom.baseUrl.replace(/%2f$/i, "").split(/%2f/i).pop()!;
    const bookName = decodeURIComponent(folder.replace(/\+/g, " "));

    await openBookPageForButtons(page, book.id);

    for (const format of ["pdf", "epub", "bloomReader"] as const) {
        const file = await downloadFile(page, format);
        expect(file.name).toBe(`${bookName}.${kExtensions[format]}`);
        expect(
            readFileSync(file.path)
                .subarray(0, kFileStarts[format].length)
                .toString("latin1"),
            `The ${format} download should be a ${kExtensions[format]} file`
        ).toBe(kFileStarts[format]);
    }
});
