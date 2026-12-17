import { expect } from "@playwright/test";
import type { Page, Request } from "@playwright/test";
import { readingStatsEndpointOf } from "../fakeLibrary/data";
import type { ReadingStatsEndpoint } from "../fakeLibrary/data";

// A collection's statistics page (`/<urlKey>/stats[/<screen>]`, CollectionStatsPage.tsx): a
// chooser of screens (Overview, Book Statistics, Bloom Reader Sessions, ...), a date range picker,
// and the chosen screen, which shows reading statistics that the page gets from the Bloom API
// (POST api.bloomlibrary.org/v1/stats/reading/<endpoint>).
//
// What these read and drive:
// - the screen chooser is a native select (`#age-native-simple`), labelled by each screen's name.
// - while the chosen screen waits for its statistics, the page shows a progress bar and hides the
//   screen. A screen that has its statistics, and found some, gives the page a "download CSV"
//   button, and the page forgets that button when the screen changes. So that button, shown, means
//   that the chosen screen has the statistics that it asked for.
// - a screen's own options (the Bloom Reader Sessions screen's grouping by week or month) are in
//   `#screen-options-portal`, beside the date range picker.
// - the date range picker is a button that opens two react-calendar calendars, "Include Events
//   From" and "To".

/** The questions that the page sent to each reading statistics endpoint, in order. */
export interface StatsRequests {
    /** The filter of each request that the page sent to `endpoint`, in order. */
    filters(endpoint: ReadingStatsEndpoint): Record<string, unknown>[];
}

/**
 * Start recording the page's requests for reading statistics. Call it before opening the stats
 * page.
 */
export function watchStatsRequests(page: Page): StatsRequests {
    const sent: { endpoint: string; filter: Record<string, unknown> }[] = [];
    page.on("request", (request: Request) => {
        const endpoint = readingStatsEndpointOf(new URL(request.url()));
        if (endpoint && request.method() === "POST")
            sent.push({
                endpoint,
                filter: request.postDataJSON()?.filter ?? {},
            });
    });
    return {
        filters: (endpoint) =>
            sent.filter((r) => r.endpoint === endpoint).map((r) => r.filter),
    };
}

/**
 * Hold back every answer to the page's requests for reading statistics until the returned function
 * is called; then each one goes on to be answered as it would have been (by the fake library).
 */
export async function holdStatsAnswers(page: Page): Promise<() => void> {
    let release: () => void = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    // Once released, the route stays, and passes each request straight on.
    await page.route(
        (url) => !!readingStatsEndpointOf(url),
        async (route) => {
            if (route.request().method() === "POST") await released;
            await route.fallback();
        }
    );
    return release;
}

/**
 * Wait for the page to ask Parse how many books match (BookCount's query, which has `count: 1` and
 * no books), and return when it has sent it.
 */
export async function waitForBookCountQuery(page: Page): Promise<void> {
    const kTimeoutMs = 20_000;
    try {
        await page.waitForRequest(
            (request) => {
                const url = new URL(request.url());
                if (!url.pathname.endsWith("/parse/classes/books"))
                    return false;
                const body = request.postDataJSON();
                return !!body && body.count === 1 && body.limit === 0;
            },
            { timeout: kTimeoutMs }
        );
    } catch (error) {
        throw new Error(
            `The page did not ask Parse how many books match within ${
                kTimeoutMs / 1000
            } seconds. ${error}`
        );
    }
}

/**
 * Open the statistics page of the collection `urlKey`, on `screen` (a screen's address, such as
 * "bloomReaderSessions"; the Overview if left out). Returns when the screen shows its statistics.
 */
export async function openStatsPage(
    page: Page,
    urlKey: string,
    screen?: string
): Promise<void> {
    await startOpeningStatsPage(page, urlKey, screen);
    await waitForStatsShown(page);
}

/**
 * Go to the statistics page of the collection `urlKey`, and return as soon as the browser has
 * loaded the site, without waiting for any statistics.
 */
export async function startOpeningStatsPage(
    page: Page,
    urlKey: string,
    screen?: string
): Promise<void> {
    await page.goto(`/${urlKey}/stats${screen ? `/${screen}` : ""}`);
}

/**
 * Choose the screen named `label` (as the chooser names it, e.g. "Book Statistics") in the screen
 * chooser. Returns when that screen shows its statistics. Fails naming the screens there are.
 */
export async function chooseStatsScreen(
    page: Page,
    label: string
): Promise<void> {
    const chooser = page.locator("#age-native-simple");
    const labels = (await chooser.locator("option").allInnerTexts()).map((l) =>
        l.trim()
    );
    if (!labels.includes(label))
        throw new Error(
            `The stats page has no screen "${label}". Its screens: ${labels
                .map((l) => `"${l}"`)
                .join(", ")}`
        );
    await chooser.selectOption({ label });
    await waitForStatsShown(page);
}

/**
 * Wait for the chosen screen to show `text` somewhere in what it draws (a table cell, a chart's
 * label, a map's legend). Fails, showing what the screen does draw, if it never does.
 */
export async function expectStatsScreenToShow(
    page: Page,
    text: string
): Promise<void> {
    await expect(page.locator("#screen")).toContainText(text);
}

/** The name of the screen that the screen chooser shows as chosen. */
export async function getChosenStatsScreen(page: Page): Promise<string> {
    return (
        await page.locator("#age-native-simple option:checked").innerText()
    ).trim();
}

/**
 * The background color of the area that the chosen screen is shown on, as the browser computes it
 * (e.g. "rgb(255, 255, 255)"). The Overview asks the page for gray; the other screens ask for
 * nothing and get white.
 */
export async function getStatsScreenBackground(page: Page): Promise<string> {
    // The page colors the element that wraps `#screen`.
    return page
        .locator("#screen")
        .locator("..")
        .evaluate((wrapper) => getComputedStyle(wrapper).backgroundColor);
}

/**
 * Press the browser's Back button. Returns when the stats page shows a screen with its statistics.
 */
export async function goBackInStatsPage(page: Page): Promise<void> {
    await page.goBack();
    await waitForStatsShown(page);
}

/**
 * On the Bloom Reader Sessions screen, choose how the chart groups the sessions ("By Week" or
 * "By Month"). Returns when the address has the new grouping and the screen shows its statistics.
 */
export async function chooseReaderSessionsGrouping(
    page: Page,
    choice: "By Week" | "By Month"
): Promise<void> {
    await page
        .locator("#screen-options-portal [aria-haspopup='listbox']")
        .click();
    await page.getByRole("option", { name: choice, exact: true }).click();
    const value = choice === "By Week" ? "week" : "month";
    await page.waitForURL((url) => url.searchParams.get("grouping") === value);
    await waitForStatsShown(page);
}

// The calendars of the open date range picker; the first is "Include Events From".
const kCalendars = ".react-calendar";

/**
 * In the date range picker, opening it if it is closed, choose day `day` of the month that the
 * "Include Events From" calendar shows (February 2010, when no start is set) as the first day of
 * the range. Returns when the address has the new start and the screen shows its statistics,
 * leaving the picker as the page leaves it.
 */
export async function chooseStatsStartDay(
    page: Page,
    day: number
): Promise<void> {
    if (!(await isDateRangePickerOpen(page)))
        // The picker's button names the range: "All Time", or "<start> — <end>".
        await page
            .getByRole("button", { name: /^(All Time|.+ — .+)$/ })
            .click();
    await page
        .locator(kCalendars)
        .first()
        .locator(
            "button.react-calendar__month-view__days__day:not(.react-calendar__month-view__days__day--neighboringMonth)"
        )
        .filter({ hasText: new RegExp(`^${day}$`) })
        .click();
    await page.waitForURL((url) => url.searchParams.has("start"));
    await waitForStatsShown(page);
}

/** Whether the date range picker is open, showing its calendars. */
export async function isDateRangePickerOpen(page: Page): Promise<boolean> {
    return page.locator(kCalendars).first().isVisible();
}

/**
 * Wait until the stats page shows the chosen screen with the statistics that it asked for (see the
 * comment at the top of this file: the "download CSV" button).
 */
export async function waitForStatsShown(page: Page): Promise<void> {
    await expect(page.getByAltText("download CSV")).toBeVisible();
}
