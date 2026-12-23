import { DataSource } from "../connection/DataSource";

// The site serves two copies of bloom-player. Almost every book is read in the first. The second is
// built from bloom-player's games-2027 branch (npm dist-tag "games-2027"), and only it can play the
// new game pages made by the games-2027 branch of BloomDesktop.
// When bloom-player's normal releases can play those pages, delete the second copy and this file.
const kBloomPlayerPath = "/bloom-player/bloomplayer.htm";
// Inside the first copy's folder, so that the deploy workflow caches and cleans up both alike.
const kGames2027PlayerPath = "/bloom-player/games-2027/bloomplayer.htm";

/** The tag on a book whose games need the games-2027 player. */
export const kGames2027Tag = "tag:games-2027";

/**
 * The path of the player that a book with these tags is read in. The games-2027 player is
 * unreleased, so only the dev library uses it, whatever tags a production book has.
 */
export function getBloomPlayerPath(
    bookTags: string[] | undefined,
    dataSource: DataSource
): string {
    return dataSource === DataSource.Dev && bookTags?.includes(kGames2027Tag)
        ? kGames2027PlayerPath
        : kBloomPlayerPath;
}

/** Whether this is the address of either copy of bloom-player. */
export function isBloomPlayerUrl(url: string): boolean {
    return [kBloomPlayerPath, kGames2027PlayerPath].some((path) =>
        url.includes(path)
    );
}
