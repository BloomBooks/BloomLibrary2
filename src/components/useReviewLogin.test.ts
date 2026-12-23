import { describe, expect, it } from "vitest";
import { mayReview } from "./useReviewLogin";

describe("mayReview", () => {
    const uploader = { username: "uploader" };
    const staff = { username: "staff", moderator: true };
    const other = { username: "other", moderator: false };
    it.each([
        { who: "another user", user: other, draft: true, may: true },
        { who: "another user", user: other, draft: false, may: false },
        { who: "the uploader", user: uploader, draft: false, may: true },
        { who: "staff", user: staff, draft: false, may: true },
    ])("$who, draft=$draft: $may", ({ user, draft, may }) => {
        expect(mayReview(user, { draft, uploader })).toBe(may);
    });
});
