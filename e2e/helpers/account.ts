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
    const password = getTestAccountPassword(account);
    const email = testAccountEmail(account);

    await page.locator("[aria-controls='login-menu']").click();
    await page.locator("#login-menu").getByRole("menuitem").click();
    // FirebaseUI's own class names: its text follows the browser's language, its classes do not.
    await page.locator(".firebaseui-idp-password").click();
    await page.locator("input[name=email]").fill(email);
    await page.locator(".firebaseui-id-submit").click();
    await page.locator("input[name=password]").fill(password);
    await page.locator(".firebaseui-id-submit").click();

    const userMenuButton = page.locator("[aria-controls='logout-menu']");
    await expect(
        userMenuButton,
        `The site did not show a signed-in user after signing in as ${email}`
    ).toBeVisible({ timeout: 30_000 });
    await userMenuButton.click();
    await expect(page.locator("#logout-menu")).toContainText(email);
    await page.keyboard.press("Escape");
    await expect(page.locator("#logout-menu")).toBeHidden();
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
    await page.locator("[aria-controls='logout-menu']").click();
    await page
        .locator("#logout-menu")
        .getByRole("menuitem", { name: "Log Out" })
        .click();
    await expect(
        page.locator("[aria-controls='login-menu']"),
        "The site should offer Sign In again after Log Out"
    ).toBeVisible({ timeout: 30_000 });
}
