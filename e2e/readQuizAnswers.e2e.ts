import { randomUUID } from "node:crypto";
import type { BrowserContext, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import type { DevBooks } from "./fixtures";
import {
    kTestBookShow,
    serveTestBook,
    testBookBaseUrl,
} from "./helpers/harvestedFiles";
import {
    chooseShownQuizAnswer,
    getPageSlidePosition,
    getShownPageId,
    getShownQuizAnswers,
    openReadView,
    recordPlayerSounds,
    slideFingerOnShownQuizAnswer,
    takePlayerSounds,
    turnToFirstQuizPage,
} from "./helpers/readView";
import type { Hand } from "./helpers/readView";

// Test case 747, "Comprehension Buttons Navigate Page":
// https://app.notion.com/p/Comprehension-Buttons-Navigate-Page-3f24bb19df1281209d66fff831201eeb
//
// The case answers a comprehension quiz in a book that bloomlibrary.org's READ shows, and on touch
// devices, and checks that choosing an answer does not turn the page: bloom-player's Swiper takes
// a quick sideways drag of the mouse or a finger on a page, however short, as a swipe, so a reader
// whose hand moved a little while choosing an answer often turned the page (BL-13999).
//
// The test makes a book on dev and serves its harvested files from e2e/testBooks/quiz, whose quiz
// is the one of bloom-player's test book Bloom5.4-activities. It chooses each answer with the mouse
// and with a finger on an emulated touch screen, while the hand moves toward one page and then the
// other, and checks that the player marks the answer, plays its sound once and stays on the quiz.
// The test reads which sounds the player starts; it hears nothing. bloom-player's own suite
// (e2e/quiz-answer-click.spec.ts in BloomBooks/bloom-player) checks the same in the player alone.
// Bloom Reader, and real phones and tablets, stay with a person.

const kCorrect = 0;
const kWrong = 1;

/** Make a book on dev whose READ shows e2e/testBooks/quiz, open it, and turn to its quiz. */
async function openQuizInRead(
    page: Page,
    context: BrowserContext,
    devBooks: DevBooks
): Promise<void> {
    const bookInstanceId = randomUUID();
    await serveTestBook(context, {
        bookInstanceId,
        folder: "quiz",
        title: "Quiz",
    });
    const book = await devBooks.make({
        bookInstanceId,
        baseUrl: testBookBaseUrl(bookInstanceId),
        show: kTestBookShow,
    });
    await openReadView(page, book.id);
    await turnToFirstQuizPage(page);
}

for (const hand of ["mouse", "finger"] as Hand[]) {
    test.describe(`with a ${hand}`, () => {
        test.use({ hasTouch: hand === "finger" });

        test(`[Test Case ID 747] READ: choosing a quiz answer with a ${hand} that moves a little marks it, plays its sound and does not turn the page`, async ({
            page,
            context,
            devBooks,
        }) => {
            await recordPlayerSounds(page);
            await openQuizInRead(page, context, devBooks);
            const quizPage = await getShownPageId(page);
            const restingPosition = await getPageSlidePosition(page);
            const answers = await getShownQuizAnswers(page);
            expect(
                answers.map((answer) => answer.isCorrect),
                "test setup: the quiz's first answer should be its correct one, and its second a wrong one"
            ).toEqual([true, false]);
            await takePlayerSounds(page);

            for (const { answer, toward, ticked, sound } of [
                {
                    answer: kWrong,
                    toward: "left",
                    ticked: false,
                    sound: /wrong/i,
                },
                {
                    answer: kCorrect,
                    toward: "right",
                    ticked: true,
                    sound: /right|correct/i,
                },
            ] as const) {
                const what = `Choosing the ${
                    answer === kCorrect ? "correct" : "wrong"
                } answer with a ${hand} that moves to the ${toward}`;
                await test.step(what, async () => {
                    const positions = await chooseShownQuizAnswer(
                        page,
                        answer,
                        hand,
                        toward
                    );
                    for (const position of positions)
                        expect(
                            position,
                            `${what} should not slide the page`
                        ).toBe(restingPosition);
                    expect(
                        await getShownPageId(page),
                        `${what} should leave the quiz showing`
                    ).toBe(quizPage);
                    const chosen = (await getShownQuizAnswers(page))[answer];
                    expect(
                        chosen.wasChosen,
                        `${what} should mark it as chosen`
                    ).toBe(true);
                    expect(
                        chosen.isTicked,
                        `${what} should ${ticked ? "" : "not "}tick its box`
                    ).toBe(ticked);
                    expect(
                        await takePlayerSounds(page),
                        `${what} should play its sound once`
                    ).toEqual([expect.stringMatching(sound)]);
                });
            }
        });
    });
}

test.describe("on a touch screen", () => {
    test.use({ hasTouch: true });

    test("[Test Case ID 747] READ: a short quick slide of a finger on a quiz answer does not turn the page", async ({
        page,
        context,
        devBooks,
    }) => {
        await openQuizInRead(page, context, devBooks);
        const quizPage = await getShownPageId(page);
        const restingPosition = await getPageSlidePosition(page);

        for (const toward of ["left", "right"] as const) {
            const what = `A 24-pixel slide to the ${toward} on an answer`;
            const positions = await slideFingerOnShownQuizAnswer(
                page,
                kCorrect,
                toward,
                24
            );
            for (const position of positions)
                expect(position, `${what} should not slide the page`).toBe(
                    restingPosition
                );
            expect(
                await getShownPageId(page),
                `${what} should leave the quiz showing`
            ).toBe(quizPage);
        }
    });
});
