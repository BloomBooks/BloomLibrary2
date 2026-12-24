import { expect, test } from "./fixtures";
import {
    getSignedInEmail,
    getUserMenuItems,
    isAvatarShown,
    signInAs,
    signOut,
    testAccountEmail,
} from "./helpers/account";
import {
    isPermissionNoticeShown,
    openBookPageAsSignedInUser,
} from "./helpers/bookOwnerControls";
import { closeReportDialog, pressReport } from "./helpers/bookPage";

// Signing in to Bloom Library with an email and password, logging out, and how the site recognises
// a moderator, on dev.bloomlibrary.org with the suite's test accounts.

const kSignInItem = "Sign In / Sign Up";
const kModeratorsItem = "Show Troubleshooting Stuff (staff only)";

test("Sign In with an email and password shows the person's avatar and menu, and holds after a reload", async ({
    page,
}) => {
    await page.goto("/");
    expect(await getUserMenuItems(page)).toEqual([kSignInItem]);

    await signInAs(page, "tester");
    expect(await isAvatarShown(page)).toBe(true);
    expect(await getUserMenuItems(page)).toEqual([
        testAccountEmail("tester"),
        "My Books",
        "Log Out",
    ]);

    await page.reload();
    await expect
        .poll(() => getSignedInEmail(page), { timeout: 30_000 })
        .toBe(testAccountEmail("tester"));
    expect(await isAvatarShown(page)).toBe(true);
});

test("Log Out shows the page as an anonymous person sees it", async ({
    page,
    devBooks,
}) => {
    const myBook = await devBooks.make({
        filesFrom: await devBooks.findHarvestedBookWithPdf(),
    });
    await page.goto("/");
    await signInAs(page, "tester");
    await openBookPageAsSignedInUser(page, myBook.id);
    expect(await isPermissionNoticeShown(page)).toBe(true);

    await signOut(page);

    expect(await getSignedInEmail(page)).toBeUndefined();
    expect(await getUserMenuItems(page)).toEqual([kSignInItem]);
    await expect.poll(() => isPermissionNoticeShown(page)).toBe(false);
    expect(
        (await pressReport(page)).asksToSignIn,
        "Report should ask a person who logged out to sign in"
    ).toBe(true);
    await closeReportDialog(page);
});

test("The site recognises a moderator by the parse server's roles, and an ordinary user as none", async ({
    page,
}) => {
    await page.goto("/");
    await signInAs(page, "moderator");
    expect(await getUserMenuItems(page)).toContain(kModeratorsItem);

    await signOut(page);
    await signInAs(page, "tester");
    expect(await getUserMenuItems(page)).not.toContain(kModeratorsItem);
});
