import { readFileSync } from "node:fs";
import { expect, test } from "./fixtures";

// Test case 140, "Unknown Font Harvest Fails":
// https://app.notion.com/p/Unknown-Font-Harvest-Fails-3f24bb19df1281d5b384e860ace43224
//
// When a book uses a font that the harvester does not have, the harvest fails and its log says
// "MissingFont - <the font>". The book's page then says that Bloom Library cannot fully present
// the book, names each missing font as a link to the form that asks readers about it, and still
// offers the PDF that Bloom uploaded with the book.
//
// The case uploads a book in Dancing Script and waits for dev's harvester. Here the test makes a
// book on dev whose harvest failed in that way, with the files (and so the PDF) of a book that dev
// has already harvested.

const kMissingFont = "Dancing Script";

test("a book whose harvest found a missing font names the font as a link, and its PDF still downloads", async ({
    page,
    devBooks,
}) => {
    const filesFrom = await devBooks.findHarvestedBookWithPdf();
    const book = await devBooks.make({
        filesFrom,
        harvestState: "Failed",
        harvestLog: [`MissingFont - ${kMissingFont}`],
    });

    await page.goto(`/book/${book.id}`);

    await expect(
        page.getByText(
            "We cannot fully present this book because it uses one or more fonts that " +
                "BloomLibrary.org does not have."
        )
    ).toBeVisible({ timeout: 30_000 });
    const fontLink = page.getByRole("link", { name: kMissingFont });
    await expect(fontLink).toBeVisible();
    const formUrl = new URL((await fontLink.getAttribute("href")) ?? "");
    expect(formUrl.hostname).toBe("docs.google.com");
    expect(formUrl.pathname).toContain("/forms/");
    // The form comes filled in with the font's name and the book's page.
    expect(Array.from(formUrl.searchParams.values())).toEqual(
        expect.arrayContaining([kMissingFont])
    );
    expect(formUrl.toString()).toContain(`/book/${book.id}`);

    const download = page.waitForEvent("download", { timeout: 60_000 });
    await page.getByRole("button", { name: /Download PDF/ }).click();
    const pdf = await download;
    expect(pdf.suggestedFilename()).toMatch(/\.pdf$/i);
    expect(await pdf.failure()).toBeNull();
    const file = readFileSync(await pdf.path());
    expect(file.subarray(0, 5).toString("latin1")).toBe("%PDF-");
});
