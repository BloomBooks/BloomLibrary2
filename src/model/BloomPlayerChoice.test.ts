import { DataSource } from "../connection/DataSource";
import {
    getBloomPlayerPath,
    isBloomPlayerUrl,
    kGames2027Tag,
} from "./BloomPlayerChoice";

const normalPlayer = getBloomPlayerPath([], DataSource.Dev);
const games2027Player = getBloomPlayerPath(
    ["topic:Math", kGames2027Tag],
    DataSource.Dev
);

describe("getBloomPlayerPath", () => {
    it("gives a tagged book on dev another player than other books get", () => {
        expect(games2027Player).not.toBe(normalPlayer);
    });

    it("gives a tagged book in production the normal player", () => {
        expect(getBloomPlayerPath([kGames2027Tag], DataSource.Prod)).toBe(
            normalPlayer
        );
    });

    it("gives a book with other tags, or none, the normal player", () => {
        expect(getBloomPlayerPath(["topic:Math"], DataSource.Dev)).toBe(
            normalPlayer
        );
        expect(getBloomPlayerPath(undefined, DataSource.Dev)).toBe(
            normalPlayer
        );
    });
});

describe("isBloomPlayerUrl", () => {
    it.each([normalPlayer, games2027Player])("recognizes %s", (path) => {
        expect(
            isBloomPlayerUrl(`https://dev.bloomlibrary.org${path}?url=x`)
        ).toBe(true);
    });

    it("rejects other pages of the site", () => {
        expect(
            isBloomPlayerUrl("https://dev.bloomlibrary.org/player/abc")
        ).toBe(false);
    });
});
