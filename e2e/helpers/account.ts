import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

// Signing the site in as one of the suite's test accounts on dev.bloomlibrary.org.
//
// The accounts are the ones that BloomDesktop's end-to-end suite signs in as
// (src/BloomE2E/helpers/bloomLibraryAccount.ts in BloomBooks/BloomDesktop). They exist only for
// tests. Their emails are not secret, so they are written here, where a reader can see which
// account a test uses. Their passwords are kept out of the source, each in its own environment
// variable: a User environment variable on a developer's machine, from the team's password
// manager, and a BloomBooks organization secret of the same name in CI.

/**
 * The test accounts:
 * - tester: an ordinary user, with no role. Most tests sign in as it, and the books that the
 *   `devBooks` fixture makes are its own unless a test says otherwise.
 * - moderator: in dev's parse server's "moderator" role, which Bloom Library also calls "staff".
 * - collectionEditor: an editor, in Contentful, of the collection whose filter is the tag
 *   `bookshelf:e2e-test-bookshelf` (kCollectionEditorBookshelf), so it may change any book on that
 *   bookshelf, and no other book but its own.
 */
export type TestAccount = "tester" | "moderator" | "collectionEditor";

const kAccounts: Record<
    TestAccount,
    { email: string; passwordEnvVar: string }
> = {
    tester: {
        email: "e2e-tester@example.org",
        passwordEnvVar: "BLOOM_E2E_TESTER_EMAIL_BLORG_PASSWORD",
    },
    moderator: {
        email: "e2e-moderator@example.org",
        passwordEnvVar: "BLOOM_E2E_MODERATOR_BLORG_PASSWORD",
    },
    collectionEditor: {
        email: "e2e-collection-editor@example.org",
        passwordEnvVar: "BLOOM_E2E_COLLECTION_EDITOR_BLORG_PASSWORD",
    },
};

/** The email of the ordinary test account, `tester`. */
export const kTestAccountEmail = kAccounts.tester.email;

/**
 * The bookshelf whose books the collectionEditor account may change. A book is on it when its
 * tags include `bookshelf:e2e-test-bookshelf`. No book on bloomlibrary.org itself carries that tag.
 */
export const kCollectionEditorBookshelf = "e2e-test-bookshelf";

/** The email of one test account. */
export function testAccountEmail(account: TestAccount): string {
    return kAccounts[account].email;
}

/**
 * One test account's password. Without it, the running test is skipped on a developer's machine,
 * and fails on CI, where a missing password is a missing organization secret.
 */
export function getTestAccountPassword(
    account: TestAccount = "tester"
): string {
    const { email, passwordEnvVar } = kAccounts[account];
    const password = process.env[passwordEnvVar];
    if (password) return password;
    if (process.env.CI)
        throw new Error(
            `${passwordEnvVar} is not set, so this run cannot sign in to dev.bloomlibrary.org ` +
                `as ${email}. On CI this is a missing BloomBooks organization secret.`
        );
    test.skip(
        true,
        `${passwordEnvVar} is not set. Set it from the team's password manager to run the ` +
            `tests that sign in to dev.bloomlibrary.org as ${email}.`
    );
    // test.skip throws to stop the test, so this is never reached.
    throw new Error("test.skip did not stop the test.");
}

/**
 * Sign the page in as a test account, the way a person does: the user menu's Sign In item, then
 * FirebaseUI's email and password form. Returns once the header shows the signed-in user menu with
 * the account's email, which the site does only after both Firebase and the parse server accepted
 * the login. The page may be on any of the site's pages; it stays there.
 *
 * Without the account's password, the test is skipped on a developer's machine, and fails on CI.
 */
export async function signInAs(
    page: Page,
    account: TestAccount
): Promise<void> {
    // Before the click, so that a test without the password is skipped before it does anything.
    getTestAccountPassword(account);
    await page.locator("[aria-controls='login-menu']").click();
    await page.locator("#login-menu").getByRole("menuitem").click();
    await fillSignInForm(page, account);
    expect(
        await getSignedInEmail(page),
        "The user menu should start with the signed-in account's email"
    ).toBe(testAccountEmail(account));
}

/**
 * Sign in as a test account in the sign-in dialog (FirebaseUI's email and password form) that the
 * site shows: from the user menu's Sign In item, from a button that asks the person to sign in,
 * or by itself, as `/login-for-editor` does. Returns once the header shows a signed-in user,
 * which the site does only after both Firebase and the parse server accepted the login, and once
 * the parse server has said whether the account is a moderator. It does not open the user menu,
 * which a dialog of the page may cover.
 *
 * Without the account's password, the test is skipped on a developer's machine, and fails on CI.
 */
export async function fillSignInForm(
    page: Page,
    account: TestAccount
): Promise<void> {
    const password = getTestAccountPassword(account);
    const email = testAccountEmail(account);

    // FirebaseUI's own class names: its text follows the browser's language, its classes do not.
    await page.locator(".firebaseui-idp-password").click({ timeout: 30_000 });
    await page.locator("input[name=email]").fill(email);
    await page.locator(".firebaseui-id-submit").click();
    await page.locator("input[name=password]").fill(password);
    // Once the parse server has the login, the site asks it whether the person is a moderator
    // (checkIfUserIsModerator in src/connection/ParseServerConnection.ts), and shows a moderator's
    // controls only after the answer.
    const roleAnswer = page.waitForResponse(
        (response) =>
            new URL(response.url()).pathname.endsWith("/roles") &&
            response.request().method() === "GET",
        { timeout: 30_000 }
    );
    await page.locator(".firebaseui-id-submit").click();
    // The response comes with its headers; the site reads its body and sets the role after that.
    await (await roleAnswer).finished();
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));

    await expect(
        page.locator(kSignedInUserMenuButton),
        `The site did not show a signed-in user after signing in as ${email}`
    ).toBeVisible({ timeout: 30_000 });
}

/** The session that the server gave the site when the person signed in. */
export interface ServerLogin {
    sessionToken: string;
    userId: string;
}

/**
 * Watch for the next sign-in, and resolve with the session that the server gives the site for it
 * (the answer to the site's login request, src/connection/ParseServerConnection.ts
 * `connectParseServer`). Call it before signing in.
 */
export async function watchServerLogin(page: Page): Promise<ServerLogin> {
    const response = await page.waitForResponse(
        (r) =>
            new URL(r.url()).pathname.endsWith("/users") &&
            r.request().method() === "POST",
        { timeout: 60_000 }
    );
    const body = await response.json();
    return { sessionToken: body.sessionToken, userId: body.objectId };
}

// The header's user menu (src/components/User/UserMenu.tsx) is one of two buttons: a stranger's
// icon whose menu offers Sign In, or the signed-in user's avatar whose menu starts with their email.
const kSignedOutUserMenuButton = "[aria-controls='login-menu']";
const kSignedInUserMenuButton = "[aria-controls='logout-menu']";

/**
 * The items of the header's user menu, as their text, the way a person reads them on opening it:
 * "Sign In / Sign Up" for a person who is not signed in; for a signed-in person, their email, My
 * Books, Log Out, and a moderator's "Show Troubleshooting Stuff (staff only)". Opens the menu,
 * reads it and closes it again.
 */
export async function getUserMenuItems(page: Page): Promise<string[]> {
    const signedIn = await page.locator(kSignedInUserMenuButton).isVisible();
    const menu = page.locator(signedIn ? "#logout-menu" : "#login-menu");
    await page
        .locator(signedIn ? kSignedInUserMenuButton : kSignedOutUserMenuButton)
        .click();
    await expect(menu.getByRole("menuitem").first()).toBeVisible();
    const items = (
        await menu.getByRole("menuitem").allInnerTexts()
    ).map((text) => text.trim());
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    return items;
}

/**
 * The email of the person whom the header shows signed in, or undefined when it offers Sign In.
 * Right after a page loads, the header offers Sign In until Firebase has said who is signed in, so
 * a test that expects someone signed in polls this.
 */
export async function getSignedInEmail(
    page: Page
): Promise<string | undefined> {
    if (!(await page.locator(kSignedInUserMenuButton).isVisible()))
        return undefined;
    return (await getUserMenuItems(page))[0];
}

/** Whether the header's user menu button shows the signed-in person's avatar (a picture, or a
 * circle with their initials), rather than the icon of a person who is not signed in. */
export async function isAvatarShown(page: Page): Promise<boolean> {
    return page.locator(`${kSignedInUserMenuButton} #avatarCircle`).isVisible();
}

/**
 * Open My Books from the user menu, as a signed-in person does, and return once its page shows
 * the collection (its breadcrumbs). Its books come after; read them with the collection page's
 * readers, polling.
 */
export async function openMyBooks(page: Page): Promise<void> {
    await page.locator(kSignedInUserMenuButton).click();
    await page
        .locator("#logout-menu")
        .getByRole("menuitem", { name: "My Books" })
        .click();
    await expect(page).toHaveURL(/\/my-books$/);
    await expect(
        page.getByRole("main").getByRole("link", { name: "Home", exact: true })
    ).toBeVisible({ timeout: 30_000 });
}

/** Sign the page in as the ordinary test account, `tester`; see signInAs. */
export async function signInAsTestAccount(page: Page): Promise<void> {
    await signInAs(page, "tester");
}

/**
 * Sign the page out, the way a person does: the user menu's Log Out item. Returns once the header
 * offers Sign In again. The page stays where it is.
 */
export async function signOut(page: Page): Promise<void> {
    await page.locator(kSignedInUserMenuButton).click();
    await page
        .locator("#logout-menu")
        .getByRole("menuitem", { name: "Log Out" })
        .click();
    await expect(
        page.locator(kSignedOutUserMenuButton),
        "The site should offer Sign In again after Log Out"
    ).toBeVisible({ timeout: 30_000 });
}
