import { expect, test } from "./fixtures";
import { findSearchResults } from "./helpers/book";
import {
    clickShownWidget,
    countPressesThatReachedShownWidget,
    countShownWidgetElements,
    getShownPageId,
    getShownWidgetLoadStatus,
    openReadView,
    turnToFirstWidgetPage,
} from "./helpers/readView";

// Test case 539, "Library Widgets Still Function":
// https://app.notion.com/p/Library-Widgets-Still-Function-3f24bb19df1281188382ec7716535f8b
//
// The case asks a tester to review a couple of books on Bloom Library and verify that their
// widgets still function. Here the test finds a couple of harvested books with widgets among
// dev.bloomlibrary.org's books, by the site's own search, and opens each in READ as a reader
// does. For each, the player's widget page loads the widget from the book's harvested files, the
// widget shows what its scripts build, and a click on the widget reaches it without the player
// turning the page.
//
// What a click should make a given widget do depends on the widget, and the test takes whichever
// books dev holds, so the test checks that the click reaches the widget, not what the widget does
// with it. bloom-player's own suite (e2e/widgets.spec.ts in BloomBooks/bloom-player) plays a
// crossword on a book of its own and checks the crossword's answer to a click.

const kWidgetBooksSearch = "feature:widget harvestState:Done";
const kWidgetBookCount = 2;

test("[Test Case ID 539] READ runs the widget of each of a couple of widget books, and the widget takes a click", async ({
    page,
}) => {
    const bookIds = await findSearchResults(
        page,
        kWidgetBooksSearch,
        kWidgetBookCount
    );
    for (const bookId of bookIds) {
        await test.step(`the widget of the book ${bookId}`, async () => {
            await openReadView(page, bookId);
            const widget = await turnToFirstWidgetPage(page);

            expect(
                await getShownWidgetLoadStatus(page),
                `The widget ${widget} should load from the book's files`
            ).toBe(200);
            await expect
                .poll(() => countShownWidgetElements(page), {
                    message: `The widget ${widget} should show what its scripts build`,
                })
                .toBeGreaterThan(0);

            const widgetPage = await getShownPageId(page);
            await clickShownWidget(page);
            await expect
                .poll(() => countPressesThatReachedShownWidget(page), {
                    message: `A click on the widget ${widget} should reach it`,
                })
                .toBe(1);
            expect(
                await getShownPageId(page),
                "A click on the widget should not turn the page"
            ).toBe(widgetPage);
        });
    }
});
