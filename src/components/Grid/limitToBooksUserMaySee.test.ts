import { describe, expect, it } from "vitest";
import { BooleanOptions, IFilter } from "../../IFilter";
import { User } from "../../connection/LoggedInUser";
import { limitToBooksUserMaySee } from "./limitToBooksUserMaySee";

const user = (moderator: boolean) =>
    new User({ objectId: "u1", email: "u@example.com", moderator });

const publicBooks = {
    draft: BooleanOptions.No,
    inCirculation: BooleanOptions.Yes,
};
const ownBooks = {
    uploaderObjectId: "u1",
    draft: BooleanOptions.All,
    inCirculation: BooleanOptions.All,
};

describe("limitToBooksUserMaySee", () => {
    it("shows a signed-out user only public books", () => {
        const f: IFilter = { search: "x" };
        limitToBooksUserMaySee(f, undefined);
        expect(f).toEqual({ search: "x", ...publicBooks });
    });

    it("leaves a moderator's filter alone", () => {
        const f: IFilter = { search: "x" };
        limitToBooksUserMaySee(f, user(true));
        expect(f).toEqual({ search: "x" });
    });

    it("shows any other user public books and their own", () => {
        const f: IFilter = { search: "x" };
        limitToBooksUserMaySee(f, user(false));
        expect(f).toEqual({ search: "x", anyOfThese: [publicBooks, ownBooks] });
    });

    it("limits each choice of a collection's filter, and leaves the collection's filter as it was", () => {
        const collectionChoices: IFilter[] = [
            { bookshelf: "A" },
            { bookshelf: "B" },
        ];
        const collectionFilter: IFilter = { anyOfThese: collectionChoices };

        // The grid copies the collection's filter shallowly on every render.
        const firstRender: IFilter = { ...collectionFilter };
        limitToBooksUserMaySee(firstRender, user(false));
        const secondRender: IFilter = { ...collectionFilter };
        limitToBooksUserMaySee(secondRender, user(false));

        expect(collectionChoices).toEqual([
            { bookshelf: "A" },
            { bookshelf: "B" },
        ]);
        expect(secondRender).toEqual(firstRender);
        expect(firstRender.anyOfThese).toEqual([
            { bookshelf: "A", ...publicBooks },
            { bookshelf: "A", ...ownBooks },
            { bookshelf: "B", ...publicBooks },
            { bookshelf: "B", ...ownBooks },
        ]);
    });
});
