import { expect, test } from "./fixtures";
import { testAccountEmail } from "./helpers/account";
import { openBookPage } from "./helpers/bookOwnerControls";
import {
    catchConcernReports,
    closeReportDialog,
    getReportDialog,
    pressReport,
    sendReport,
    signInFromReportDialog,
    typeConcern,
} from "./helpers/bookPage";
import { getBookPageTitle } from "./helpers/book";

// Report on a book's page, on dev.bloomlibrary.org: a person who is not signed in is asked to sign
// in; a signed-in person writes a concern and sends it. The test catches the report in the browser,
// so no report reaches the server and no email goes out, and checks what the report holds.

test("Report asks a visitor to sign in, then sends a signed-in user's concern about the book", async ({
    page,
    devBooks,
}) => {
    const reports = await catchConcernReports(page);
    const book = await devBooks.findHarvestedBookWithPdf();
    await openBookPage(page, book.id);

    expect(await pressReport(page)).toEqual({ asksToSignIn: true });
    await signInFromReportDialog(page, "tester");

    const form = await pressReport(page);
    expect(form).toEqual({
        asksToSignIn: false,
        title: await getBookPageTitle(page),
        repliesTo: testAccountEmail("tester"),
        sendEnabled: false,
    });

    const concern = "E2E test: please ignore this report about the book.";
    await typeConcern(page, concern);
    expect((await getReportDialog(page)).sendEnabled).toBe(true);
    expect(await sendReport(page)).toBe("Your concern has been reported.");
    expect(reports()).toEqual([
        {
            fromAddress: testAccountEmail("tester"),
            content: concern,
            bookId: book.id,
        },
    ]);

    // Cancel sends nothing.
    await pressReport(page);
    await typeConcern(page, concern);
    await closeReportDialog(page);
    expect(reports()).toHaveLength(1);
});
