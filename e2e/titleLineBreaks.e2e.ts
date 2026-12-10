import { expect, test } from "./fixtures";
import {
    getBookPageTitle,
    giveBookTitle,
    findFirstSearchResult,
} from "./helpers/book";

// Test case 217, "Enter & Shift-Enter in Title → Spaces on blorg":
// https://app.notion.com/p/Enter-Shift-Enter-in-Title-Spaces-on-blorg-3f24bb19df128120bf93dfb7c890be0b
//
// A book whose title was typed with Enter and Shift-Enter in Bloom reaches Bloom Library with
// line breaks in its title: newlines, carriage returns or vertical tabs (\v). The book's page
// shows each run of them as one space (Book.getBestTitle).
//
// Uploading such a book is BloomDesktop's side of the case. Here any book on dev.bloomlibrary.org
// will do: the test gives the site that book with a title that has both line breaks, and reads
// what the book's page shows.

test("[Test Case ID 217] a book's page shows the line breaks in its title as spaces", async ({
    page,
}) => {
    const bookId = await findFirstSearchResult(page, "the");
    await giveBookTitle(
        page,
        bookId,
        "Enter\nhere, Shift-Enter\u000bthere\r\nend"
    );
    await page.goto(`/book/${bookId}`);

    expect(await getBookPageTitle(page)).toBe(
        "Enter here, Shift-Enter there end"
    );
});
