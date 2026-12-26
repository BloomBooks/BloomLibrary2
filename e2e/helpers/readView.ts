import { expect } from "@playwright/test";
import type { Frame, FrameLocator, Locator, Page } from "@playwright/test";

// A book's READ view: the site's /player/<book id> page, which shows the book's harvested files in
// bloom-player, in an iframe. bloom-player shows one page at a time in a swiper, and keeps the
// pages on either side in the document, off screen. A widget page (Bloom's "Widget" page) holds
// an HTML5 widget that Bloom copied into the book's activities folder, and bloom-player shows the
// widget's own index.html in an iframe of its own, inside the page.

function player(page: Page): FrameLocator {
    return page.frameLocator("iframe");
}

/** The folder that the player was loaded from, which tells which of the site's copies it is. */
export async function getPlayerFolder(page: Page): Promise<string> {
    const src = await page.locator("iframe").getAttribute("src");
    return new URL(".", new URL(src ?? "", page.url())).pathname;
}

/** The page that the player shows now. */
function shownPage(page: Page): Locator {
    return player(page).locator(".swiper-slide-active .bloom-page");
}

/** The iframe of a widget on the page that the player shows now, if the page is a widget page. */
function shownWidgetIframe(page: Page): Locator {
    return shownPage(page).locator("iframe[src*='/activities/']");
}

/**
 * The id of the page that the player shows now: what tells one page of the book from another,
 * since Bloom gives every page an id.
 */
export async function getShownPageId(page: Page): Promise<string> {
    return (await shownPage(page).getAttribute("id")) ?? "";
}

/**
 * Open the book's page and press READ, as a reader does. Returns when the player shows a page
 * and has finished starting the book.
 *
 * For half a second after it shows the first page, bloom-player is starting the book, and the
 * player that the site serves (bloom-player 2.23.0-alpha.5) does not start the narration of a
 * page that the reader turns to in that time (BL-17177, fixed in later bloom-player versions).
 * The player marks the end of that time by giving its next-page arrow `tabindex="5"`.
 */
export async function openReadView(page: Page, bookId: string): Promise<void> {
    await page.goto(`/book/${bookId}`);
    await page.getByRole("button", { name: /^READ/ }).first().click();
    await waitForPlayerToStart(page, bookId);
}

/**
 * Open the book's READ view by its own address, as a link to it does, without the book's page.
 * Returns when the player shows a page and has finished starting the book, as openReadView does.
 * `contextLang` is the language code that a link from a language's page adds (`?lang=`).
 */
export async function openReadViewByAddress(
    page: Page,
    bookId: string,
    contextLang?: string
): Promise<void> {
    await page.goto(
        `/player/${bookId}${contextLang ? `?lang=${contextLang}` : ""}`
    );
    await waitForPlayerToStart(page, bookId);
}

/** Wait until READ of the book shows a page and the player has finished starting the book. */
export async function waitForPlayerToStart(
    page: Page,
    bookId: string
): Promise<void> {
    await expect(
        shownPage(page),
        `READ of the book ${bookId} should show a page`
    ).toBeVisible({ timeout: 60_000 });
    await expect(
        nextPageArrow(page),
        `The player should finish starting the book ${bookId}`
    ).toHaveAttribute("tabindex", "5");
}

/**
 * When the browser blocked a talking book's audio from playing by itself, the player covers the
 * page with a big play button, and a reader's first act is to press it.
 */
async function pressBigPlayButtonIfShown(page: Page): Promise<void> {
    const bigPlayButton = player(page).locator(
        ".bigButtonOverlay .bigPlayButton"
    );
    if (await bigPlayButton.isVisible()) {
        await bigPlayButton.click();
        await expect(bigPlayButton).toBeHidden();
    }
}

/**
 * Turn the player's pages with its next-page arrow, as a reader does, until it shows a page that
 * holds a widget. Returns the address that the widget's iframe loads. While the player settles
 * after it opens a book, it can ignore a click on the arrow, so a click that has not turned the
 * page within a few seconds is made again; a click that did turn it is never repeated. Fails,
 * naming the pages that it went through, when the book ends before a widget page.
 */
export async function turnToFirstWidgetPage(page: Page): Promise<string> {
    await turnToFirstPageWith(page, shownWidgetIframe, "widget");
    return (await shownWidgetIframe(page).getAttribute("src")) ?? "";
}

/**
 * Turn the player's pages with its next-page arrow, as turnToFirstWidgetPage does, until it shows
 * a comprehension quiz (Bloom's Quiz Page, which bloom-player runs as SimpleCheckboxQuiz). Fails,
 * naming the pages that it went through, when the book ends before a quiz.
 */
export async function turnToFirstQuizPage(page: Page): Promise<void> {
    await turnToFirstPageWith(page, shownQuizAnswers, "comprehension quiz");
}

async function turnToFirstPageWith(
    page: Page,
    part: (page: Page) => Locator,
    what: string
): Promise<void> {
    const pagesSeen: string[] = [];
    for (;;) {
        pagesSeen.push(await getShownPageId(page));
        if ((await part(page).count()) > 0) return;
        if (await isAtLastPage(page))
            throw new Error(
                `The book has no ${what} page; the player showed the pages ${pagesSeen.join(
                    ", "
                )}`
            );
        await turnToNextPage(page);
    }
}

function nextPageArrow(page: Page): Locator {
    return player(page).locator(".swiper-button-next").first();
}

/**
 * Whether the player runs on a touch screen (a test with `hasTouch`). There it hides its page
 * arrows, and a reader turns the page by swiping it.
 */
async function isOnTouchScreen(page: Page): Promise<boolean> {
    return player(page)
        .locator("body")
        .evaluate(() => window.matchMedia("(pointer: coarse)").matches);
}

async function isAtLastPage(page: Page): Promise<boolean> {
    const arrow = nextPageArrow(page);
    const isDisabled = () =>
        arrow.evaluate((element) =>
            element.classList.contains("swiper-button-disabled")
        );
    if (await isOnTouchScreen(page))
        return (await arrow.count()) === 0 || (await isDisabled());
    return !(await arrow.isVisible()) || (await isDisabled());
}

/** Swipe the page shown toward the left with a finger, as a reader does to turn to the next one. */
async function swipeToNextPage(page: Page): Promise<void> {
    const box = await shownPage(page).boundingBox();
    if (!box) throw new Error("The page that the player shows has no size");
    const y = box.y + box.height / 2;
    await slideFinger(page, box.x + box.width * 0.8, y, -box.width * 0.6);
}

/**
 * Press the player's next-page arrow once, as a reader does, and return when the player shows
 * the next page. On a touch screen, where the player shows no arrows, swipe the page instead.
 * When the player covers the page with its big play button (see pressBigPlayButtonIfShown), that
 * is pressed first. While the player settles after it opens a book, it can ignore a click on the
 * arrow, so a click that has not turned the page within a few seconds is made again; a click that
 * did turn it is never repeated. The player marks the next page as shown as soon as it starts to
 * slide in, so this also waits until the page has stopped moving: until then, what is on it is
 * not where a reader would press.
 */
export async function turnToNextPage(page: Page): Promise<void> {
    const pageId = await getShownPageId(page);
    await pressBigPlayButtonIfShown(page);
    const onTouchScreen = await isOnTouchScreen(page);
    await expect(async () => {
        if (onTouchScreen) await swipeToNextPage(page);
        else await nextPageArrow(page).click();
        await expect
            .poll(() => getShownPageId(page), { timeout: 4000 })
            .not.toBe(pageId);
    }).toPass({ timeout: 20_000 });
    await waitForShownPageToStop(page);
}

/** Wait until the page shown is in the same place on screen in two readings 100 ms apart. */
async function waitForShownPageToStop(page: Page): Promise<void> {
    let lastX: number | undefined;
    await expect
        .poll(
            async () => {
                const x = (await shownPage(page).boundingBox())?.x;
                const hasStopped = x !== undefined && x === lastX;
                lastX = x;
                return hasStopped;
            },
            {
                message: "The page shown should stop sliding",
                intervals: [100],
            }
        )
        .toBe(true);
}

/**
 * The page number that the page shown now carries (Bloom's data-page-number), or "" for a page
 * without one, such as the cover.
 */
export async function getShownPageNumber(page: Page): Promise<string> {
    return (await shownPage(page).getAttribute("data-page-number")) ?? "";
}

/**
 * Whether the player is playing a talking book's recording now: one of its audio elements is
 * playing and has moved past its start. This reads the player's state; it hears nothing.
 */
export async function isNarrationPlaying(page: Page): Promise<boolean> {
    return player(page)
        .locator("body")
        .evaluate(() =>
            Array.from(document.querySelectorAll("audio")).some(
                (audio) => !audio.paused && audio.currentTime > 0
            )
        );
}

/**
 * How far each of the player's audio elements has played, in seconds. Two readings a moment
 * apart that are the same show that nothing plays.
 */
export async function getNarrationPositions(page: Page): Promise<number[]> {
    return player(page)
        .locator("body")
        .evaluate(() =>
            Array.from(document.querySelectorAll("audio")).map(
                (audio) => audio.currentTime
            )
        );
}

function playPauseButton(page: Page): Locator {
    return player(page).getByRole("button", { name: "PlayPause" });
}

/**
 * What the player's play/pause button offers now, by the name of its icon: "Pause" while the
 * book plays, and another name, such as "Read Aloud", while it does not.
 */
export async function getPlayPauseButtonAction(page: Page): Promise<string> {
    const icon = playPauseButton(page).getByRole("img").first();
    if ((await icon.count()) === 0) return "";
    return icon.evaluate(
        (svg) => svg.querySelector("title")?.textContent ?? ""
    );
}

/** Press the player's play/pause button, as a reader does to pause or play the book. */
export async function pressPlayPause(page: Page): Promise<void> {
    await playPauseButton(page).click();
}

/** A box on screen, in the coordinates of the site's own page. */
export interface ScreenBox {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** The text box of the page shown that is too long for its place, which the scrollbar scrolls. */
function scrolledText(page: Page): Locator {
    return shownPage(page).locator(".bloom-editable.overflow").first();
}

/**
 * Where the scrollbar that bloom-player gives a text box too long for its page shows: the box of
 * its thumb (NiceScroll's cursor), the box of the page shown, and the box of the text that it
 * scrolls. Returns undefined when the page shown has no such scrollbar on screen.
 */
export async function getShownPageScrollbar(
    page: Page
): Promise<{ thumb: ScreenBox; page: ScreenBox; text: ScreenBox } | undefined> {
    const thumb = player(page)
        .locator(".nicescroll-cursors")
        .filter({ visible: true });
    if ((await thumb.count()) !== 1) return undefined;
    if ((await scrolledText(page).count()) === 0) return undefined;
    const thumbBox = await thumb.boundingBox();
    const pageBox = await shownPage(page).boundingBox();
    const textBox = await scrolledText(page).boundingBox();
    if (!thumbBox || !pageBox || !textBox) return undefined;
    return { thumb: thumbBox, page: pageBox, text: textBox };
}

/** How far the text that the scrollbar scrolls is scrolled now, in pixels from its top. */
export async function getShownPageTextScroll(page: Page): Promise<number> {
    return scrolledText(page).evaluate((text) => text.scrollTop);
}

/**
 * Where the player's row of pages stands: the transform of Swiper's wrapper, which moves
 * whenever a page slides, even part of the way.
 */
export async function getPageSlidePosition(page: Page): Promise<string> {
    return player(page)
        .locator(".swiper-wrapper")
        .evaluate((wrapper) => (wrapper as HTMLElement).style.transform);
}

/**
 * Drag the thumb of the shown page's scrollbar down by `distance` pixels with the mouse, as a
 * reader does, while the hand wanders left and right as a hand on a mouse does, and let go.
 * Swiper takes a sideways mouse drag on a page as a swipe, so the wandering is what would slide
 * the page. Returns where the row of pages stood (getPageSlidePosition) after each step of the
 * drag, and then every 100 ms for a second after the mouse lets go, the time that Swiper takes
 * to finish a swipe that the drag started. Fails when the page shown has no scrollbar.
 */
export async function dragShownPageScrollbar(
    page: Page,
    distance: number
): Promise<string[]> {
    const scrollbar = await getShownPageScrollbar(page);
    if (!scrollbar)
        throw new Error("The page that the player shows has no scrollbar");
    const startX = scrollbar.thumb.x + scrollbar.thumb.width / 2;
    const startY = scrollbar.thumb.y + scrollbar.thumb.height / 2;
    const slidePositions: string[] = [];
    const steps = 12;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    for (let i = 1; i <= steps; i++) {
        const sideways = (i % 2 === 0 ? -1 : 1) * 60 - i * 8;
        await page.mouse.move(
            startX + sideways,
            startY + (distance * i) / steps,
            { steps: 3 }
        );
        slidePositions.push(await getPageSlidePosition(page));
    }
    await page.mouse.up();
    slidePositions.push(...(await watchPageSlidePositions(page)));
    return slidePositions;
}

/**
 * Where the row of pages stands (getPageSlidePosition) every 100 ms for a second, the time that
 * Swiper takes to finish a swipe that a hand started. Watching for a slide takes a span of time:
 * there is nothing to wait for when, as it should, nothing happens.
 */
async function watchPageSlidePositions(page: Page): Promise<string[]> {
    const slidePositions: string[] = [];
    for (let i = 0; i < 10; i++) {
        await page.waitForTimeout(100);
        slidePositions.push(await getPageSlidePosition(page));
    }
    return slidePositions;
}

/** The frame of the widget on the page that the player shows now. */
async function shownWidgetFrame(page: Page): Promise<Frame> {
    const frame = await (
        await shownWidgetIframe(page).elementHandle()
    )?.contentFrame();
    if (!frame)
        throw new Error("The page that the player shows has no widget frame");
    return frame;
}

/** The HTTP status of the widget's own index.html, as its frame loaded it. */
export async function getShownWidgetLoadStatus(page: Page): Promise<number> {
    const frame = await shownWidgetFrame(page);
    await frame.waitForLoadState("load");
    return frame.evaluate(() => {
        const [navigation] = performance.getEntriesByType(
            "navigation"
        ) as PerformanceNavigationTiming[];
        return navigation?.responseStatus ?? 0;
    });
}

/**
 * The number of the widget's own elements that show on screen (that have a size), other than its
 * body. A widget's scripts build what it shows, so a widget that runs shows some.
 */
export async function countShownWidgetElements(page: Page): Promise<number> {
    const frame = await shownWidgetFrame(page);
    return frame.evaluate(
        () =>
            Array.from(document.body.querySelectorAll("*")).filter(
                (element) => {
                    const box = element.getBoundingClientRect();
                    return box.width > 0 && box.height > 0;
                }
            ).length
    );
}

const kClicksKey = "e2eClicksThatReachedTheWidget";

/**
 * Click the middle of the widget on the page that the player shows now, as a reader does. Before
 * the click, the widget's window starts counting the presses that reach it
 * (countPressesThatReachedShownWidget reads the count). The count is kept in the widget's session
 * storage, so it survives when the click makes the widget load another of its own pages. Playwright
 * clicks where the widget shows, so when something of the player lies over the widget, the click
 * goes to that instead and the count stays at 0.
 */
export async function clickShownWidget(page: Page): Promise<void> {
    const frame = await shownWidgetFrame(page);
    await frame.evaluate((key) => {
        sessionStorage.setItem(key, "0");
        window.addEventListener(
            "pointerdown",
            () =>
                sessionStorage.setItem(
                    key,
                    String(Number(sessionStorage.getItem(key) ?? "0") + 1)
                ),
            { capture: true }
        );
    }, kClicksKey);
    const box = await shownWidgetIframe(page).boundingBox();
    if (!box) throw new Error("The widget's iframe has no size on screen");
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

/** How many presses reached the widget since clickShownWidget began counting them. */
export async function countPressesThatReachedShownWidget(
    page: Page
): Promise<number> {
    const frame = await shownWidgetFrame(page);
    return frame.evaluate(
        (key) => Number(sessionStorage.getItem(key) ?? "0"),
        kClicksKey
    );
}

/**
 * The answers of the comprehension quiz on the page shown now, other than the empty answers that
 * Bloom keeps on a Quiz Page for more.
 */
function shownQuizAnswers(page: Page): Locator {
    return shownPage(page).locator(".checkbox-and-textbox-choice:not(.empty)");
}

/** What a reader sees of one answer of a comprehension quiz. */
export interface QuizAnswer {
    text: string;
    /** The book marks this answer as the correct one. */
    isCorrect: boolean;
    /** The reader has chosen this answer at some point (the player marks it when they do). */
    wasChosen: boolean;
    /** The answer's box is ticked: the player ticks the correct answer once it is chosen. */
    isTicked: boolean;
}

/** The answers of the comprehension quiz on the page that the player shows now, in order. */
export async function getShownQuizAnswers(page: Page): Promise<QuizAnswer[]> {
    return shownQuizAnswers(page).evaluateAll((answers) =>
        answers.map((answer) => ({
            text: (answer.textContent ?? "").replace(/\s+/g, " ").trim(),
            isCorrect: answer.classList.contains("correct-answer"),
            wasChosen: answer.classList.contains("wasSelectedAtOnePoint"),
            isTicked: !!answer.querySelector<HTMLInputElement>("input")
                ?.checked,
        }))
    );
}

/** A pointing hand: a mouse, or a finger on a touch screen. */
export type Hand = "mouse" | "finger";

/** Which way a hand wanders across the page. */
export type Sideways = "left" | "right";

/**
 * Where to press on an answer and where to let go: inside the answer, so that the browser still
 * takes it as a click, while the hand wanders sideways as far as the answer allows.
 */
async function wanderAcrossAnswer(
    page: Page,
    answerIndex: number,
    direction: Sideways
): Promise<{ startX: number; endX: number; y: number }> {
    const box = await shownQuizAnswers(page).nth(answerIndex).boundingBox();
    if (!box)
        throw new Error(
            `Answer ${answerIndex} of the quiz shown has no size on screen; the answers are ${JSON.stringify(
                await getShownQuizAnswers(page)
            )}`
        );
    const y = box.y + box.height / 2;
    const margin = 4;
    const left = box.x + margin;
    const right = box.x + box.width - margin;
    return direction === "left"
        ? { startX: right, endX: left, y }
        : { startX: left, endX: right, y };
}

/**
 * Put one finger down at (x, y), move it sideways by `distance` pixels in three quick steps, and
 * lift it. Playwright's touchscreen can only tap, so this sends the touch events through the
 * Chrome DevTools Protocol. The test must run with `hasTouch`. `afterEachMove`, when given, runs
 * after each step, while the finger is still down.
 */
async function slideFinger(
    page: Page,
    x: number,
    y: number,
    distance: number,
    afterEachMove?: () => Promise<void>
): Promise<void> {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x, y }],
    });
    for (let i = 1; i <= 3; i++) {
        await cdp.send("Input.dispatchTouchEvent", {
            type: "touchMove",
            touchPoints: [{ x: x + (distance * i) / 3, y: y + 1 }],
        });
        await afterEachMove?.();
    }
    await cdp.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
    });
    await cdp.detach();
}

/**
 * Choose answer `answerIndex` of the quiz shown, with the mouse or a finger, as a reader does
 * whose hand moves a little sideways while it presses: the mouse moves quickly across the answer
 * between pressing and letting go, and the finger moves 6 pixels, which the browser still takes
 * as a tap. Swiper takes a quick sideways drag of the mouse or a finger on a page, however short,
 * as a swipe that turns the page (BL-13999). Returns where the row of pages stood
 * (getPageSlidePosition) after each step of the move, and then every 100 ms for a second after
 * the hand let go.
 */
export async function chooseShownQuizAnswer(
    page: Page,
    answerIndex: number,
    hand: Hand,
    direction: Sideways
): Promise<string[]> {
    const { startX, endX, y } = await wanderAcrossAnswer(
        page,
        answerIndex,
        direction
    );
    const slidePositions: string[] = [];
    const readPosition = async () => {
        slidePositions.push(await getPageSlidePosition(page));
    };
    if (hand === "mouse") {
        const steps = 5;
        await page.mouse.move(startX, y);
        await page.mouse.down();
        for (let i = 1; i <= steps; i++) {
            await page.mouse.move(
                startX + ((endX - startX) * i) / steps,
                y + 2
            );
            await readPosition();
        }
        await page.mouse.up();
    } else {
        await slideFinger(
            page,
            startX,
            y,
            direction === "left" ? -6 : 6,
            readPosition
        );
    }
    slidePositions.push(...(await watchPageSlidePositions(page)));
    return slidePositions;
}

/**
 * Slide a finger quickly by `distance` pixels on answer `answerIndex` of the quiz shown, too far
 * for the browser to take it as a tap. Returns where the row of pages stood
 * (getPageSlidePosition) after each step of the slide, and then every 100 ms for a second after
 * the finger lifted.
 */
export async function slideFingerOnShownQuizAnswer(
    page: Page,
    answerIndex: number,
    direction: Sideways,
    distance: number
): Promise<string[]> {
    const { startX, y } = await wanderAcrossAnswer(
        page,
        answerIndex,
        direction
    );
    const slidePositions: string[] = [];
    await slideFinger(
        page,
        startX,
        y,
        direction === "left" ? -distance : distance,
        async () => {
            slidePositions.push(await getPageSlidePosition(page));
        }
    );
    slidePositions.push(...(await watchPageSlidePositions(page)));
    return slidePositions;
}

type SoundLog = { e2ePlayedSounds?: string[] };

/**
 * Keep the address of every sound that the player starts, in every frame of the page, from the
 * page's next navigation on; call it before openReadView. takePlayerSounds reads the list. This
 * reads what the player asks the browser to play; it hears nothing.
 */
export async function recordPlayerSounds(page: Page): Promise<void> {
    await page.addInitScript(() => {
        const log = (window as unknown) as SoundLog;
        log.e2ePlayedSounds = [];
        const play = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
            log.e2ePlayedSounds!.push(this.currentSrc || this.src);
            return play.call(this);
        };
    });
}

/**
 * The addresses of the sounds that the player started since recordPlayerSounds began, or since
 * the last call of this, which empties the list.
 */
export async function takePlayerSounds(page: Page): Promise<string[]> {
    return player(page)
        .locator("body")
        .evaluate(() => {
            const log = (window as unknown) as SoundLog;
            const sounds = log.e2ePlayedSounds ?? [];
            log.e2ePlayedSounds = [];
            return sounds;
        });
}

/**
 * The text that a reader sees on the page that the player shows now: the text of its boxes in
 * the language that the player shows, without the boxes that it hides.
 */
export async function getShownPageText(page: Page): Promise<string> {
    return (await shownPage(page).innerText()).trim();
}

function playerBackButton(page: Page): Locator {
    return player(page).getByTestId("history-back-button");
}

/**
 * Whether the player offers its back button (three dots in the site's frame). The site asks for
 * it only when the reader did not come to READ from the book's own page (ReadBookPage.tsx's
 * showBackButton), and the player then shows it greyed out.
 */
export async function isPlayerBackButtonOffered(page: Page): Promise<boolean> {
    const button = playerBackButton(page);
    return (await button.count()) > 0 && (await button.isEnabled());
}

/** Wait until the site shows the page of the book `bookId`, with the book's title. */
async function waitForBookPage(page: Page, bookId: string): Promise<void> {
    await expect
        .poll(() => new URL(page.url()).pathname, {
            message: `The site should show the page of the book ${bookId}`,
            timeout: 30_000,
        })
        .toMatch(new RegExp(`/book/${bookId}$`));
    await expect(
        page.getByRole("main").locator("h1").first(),
        `The page of the book ${bookId} should show the book`
    ).toBeVisible({ timeout: 30_000 });
}

/**
 * Press the player's back button, as a reader does to leave READ, and return when the site shows
 * the book's page. Fails when the player does not offer the button.
 */
export async function pressPlayerBackButton(
    page: Page,
    bookId: string
): Promise<void> {
    if (!(await isPlayerBackButtonOffered(page)))
        throw new Error("The player does not offer its back button");
    await playerBackButton(page).click();
    await waitForBookPage(page, bookId);
}

/**
 * Press the browser's Back, as a reader does to leave READ, and return when the site shows the
 * book's page.
 */
export async function goBackFromReadView(
    page: Page,
    bookId: string
): Promise<void> {
    await page.goBack();
    await waitForBookPage(page, bookId);
}

/** Whether the site's page is in full screen now (the browser's own full screen). */
export async function isFullScreen(page: Page): Promise<boolean> {
    return page.evaluate(() => document.fullscreenElement !== null);
}

/** Whether the player's bar shows its Full Screen button where a reader can see it. */
export async function isPlayerFullScreenButtonShown(
    page: Page
): Promise<boolean> {
    return player(page)
        .locator("#control-bar button:has([aria-label='Full Screen'])")
        .first()
        .isVisible();
}
