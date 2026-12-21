import { expect, test } from "./fixtures";
import {
    dragShownPageScrollbar,
    getNarrationPositions,
    getPageSlidePosition,
    getPlayPauseButtonAction,
    getShownPageId,
    getShownPageNumber,
    getShownPageScrollbar,
    getShownPageTextScroll,
    isNarrationPlaying,
    openReadView,
    pressPlayPause,
    turnToNextPage,
} from "./helpers/readView";

// Test case 721, "Pages Don't Slide While Scrolling":
// https://app.notion.com/p/Pages-Don-t-Slide-While-Scrolling-3f24bb19df128182a140d0f536062068
//
// The case opens the talking book "1 - Beginning with God Landscape" in READ, turns to page 1,
// pauses the narration, and drags the scrollbar that bloom-player gives page 1's text, which is
// too long for the page. The page must not slide while the scrollbar is dragged, although
// bloom-player's Swiper takes a sideways mouse drag on a page as a swipe (BL-14079).
//
// The test opens dev.bloomlibrary.org's copy of that book by its id. Staff took that copy out of
// circulation, so the site's search does not list it, and the case's steps that find the book
// from the English page and the search box stay with a person. bloom-player's own suite
// (e2e/scroll-without-swipe.spec.ts in BloomBooks/bloom-player) checks the same drag on a book of
// its own. The test reads the player's audio elements to see whether the book plays; it hears
// nothing.

const kBeginningWithGodLandscape = "OjEvuUT5pT";

test("[Test Case ID 721] READ: dragging page 1's scrollbar scrolls its text and does not slide the page", async ({
    page,
}) => {
    await openReadView(page, kBeginningWithGodLandscape);

    await test.step(
        "Next Page shows page 1, and its narration plays",
        async () => {
            await turnToNextPage(page);
            expect(
                await getShownPageNumber(page),
                "Next Page should show page 1"
            ).toBe("1");
            await expect
                .poll(() => isNarrationPlaying(page), {
                    message: "Page 1's narration should start playing",
                    timeout: 15_000,
                })
                .toBe(true);
            expect(await getPlayPauseButtonAction(page)).toBe("Pause");
        }
    );

    let pausedAt: number[] = [];
    await test.step("Pause stops the book", async () => {
        await pressPlayPause(page);
        await expect
            .poll(() => isNarrationPlaying(page), {
                message: "Pause should stop the narration",
            })
            .toBe(false);
        await expect
            .poll(() => getPlayPauseButtonAction(page), {
                message: "After Pause, the button should offer to play again",
            })
            .not.toBe("Pause");
        pausedAt = await getNarrationPositions(page);
    });

    await test.step(
        "the scrollbar shows wholly inside page 1, on its right side",
        async () => {
            // bloom-player adds the scrollbar once the page has finished sliding in.
            await expect
                .poll(() => getShownPageScrollbar(page), {
                    message: "Page 1's long text should have a scrollbar",
                })
                .toBeDefined();
            const { thumb, page: pageBox, text } = (await getShownPageScrollbar(
                page
            ))!;
            expect(thumb.width).toBeGreaterThan(2);
            expect(thumb.height).toBeGreaterThan(5);
            expect(thumb.x).toBeGreaterThanOrEqual(pageBox.x);
            expect(thumb.x + thumb.width).toBeLessThanOrEqual(
                pageBox.x + pageBox.width
            );
            expect(thumb.y).toBeGreaterThanOrEqual(pageBox.y);
            expect(thumb.y + thumb.height).toBeLessThanOrEqual(
                pageBox.y + pageBox.height
            );
            expect(
                thumb.x + thumb.width / 2,
                "The scrollbar should be at the right side of the text"
            ).toBeGreaterThan(text.x + text.width / 2);
            expect(
                thumb.x + thumb.width / 2,
                "The scrollbar should be on the right side of the page"
            ).toBeGreaterThan(pageBox.x + pageBox.width / 2);
        }
    );

    await test.step(
        "dragging the scrollbar scrolls the text and does not slide the page",
        async () => {
            const restingPosition = await getPageSlidePosition(page);
            const page1 = await getShownPageId(page);
            const scrollBeforeDrag = await getShownPageTextScroll(page);
            const positionsDuringDrag = await dragShownPageScrollbar(page, 150);

            expect(
                (await getShownPageTextScroll(page)) - scrollBeforeDrag,
                "Dragging the scrollbar should scroll page 1's text"
            ).toBeGreaterThan(50);
            for (const position of positionsDuringDrag)
                expect(
                    position,
                    "The page should not slide while the scrollbar is dragged, nor after the mouse lets go"
                ).toBe(restingPosition);
            expect(await getShownPageId(page), "Page 1 should still show").toBe(
                page1
            );
        }
    );

    // Some seconds have passed since Pause, which is long enough for a book that had not really
    // stopped to have moved on.
    expect(
        await getNarrationPositions(page),
        "The narration should stay where Pause stopped it"
    ).toEqual(pausedAt);
    expect(await isNarrationPlaying(page)).toBe(false);
});
