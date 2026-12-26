import { randomUUID } from "node:crypto";
import { kGames2027Tag } from "../src/model/BloomPlayerChoice";
import { expect, test } from "./fixtures";
import { fakeBook } from "./fakeLibrary/data";
import { serveTestBook, testBookBaseUrl } from "./helpers/harvestedFiles";
import { getPlayerFolder, openReadViewByAddress } from "./helpers/readView";

// READ on dev opens a book tagged for the games-2027 player in that copy of bloom-player, and any
// other book in the normal one (src/model/BloomPlayerChoice.ts). openReadViewByAddress waits until
// the player shows a page of the book, so each test also checks that the site serves that player.

for (const { name, tags, playerFolder } of [
    {
        name: "a book tagged for the games-2027 player",
        tags: [kGames2027Tag],
        playerFolder: "/bloom-player/games-2027/",
    },
    {
        name: "a book without that tag",
        tags: ["topic:Math"],
        playerFolder: "/bloom-player/",
    },
]) {
    test(`READ opens ${name} in ${playerFolder}`, async ({
        page,
        context,
        fakeLibrary,
    }) => {
        const bookInstanceId = randomUUID();
        const book = fakeBook({
            title: "Quiz",
            tags,
            fields: {
                bookInstanceId,
                baseUrl: testBookBaseUrl(bookInstanceId),
            },
        });
        fakeLibrary.add({ books: [book] });
        await serveTestBook(context, {
            bookInstanceId,
            folder: "quiz",
            title: "Quiz",
        });

        await openReadViewByAddress(page, book.objectId as string);

        expect(await getPlayerFolder(page)).toBe(playerFolder);
    });
}
