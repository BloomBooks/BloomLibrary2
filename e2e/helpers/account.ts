import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

// Signing the site in as the suite's test account on dev.bloomlibrary.org.
//
// The account is the one that BloomDesktop's end-to-end suite signs in as
// (src/BloomE2E/helpers/bloomLibraryAccount.ts in BloomBooks/BloomDesktop): an ordinary account,
// with no moderator or other role, that exists only for tests. Its email is not secret, so it is
// written here, where a reader can see which account a test uses. Its password is kept out of the
// source, in the environment variable below: a User environment variable on a developer's
// machine, from the team's password manager, and the BloomBooks organization secret in CI.

export const kTestAccountEmail = "e2e-tester@example.org";

const kPasswordEnvVar = "BLOOM_E2E_TESTER_EMAIL_BLORG_PASSWORD";

/**
 * The test account's password. Without it, the running test is skipped on a developer's machine,
 * and fails on CI, where a missing password is a missing organization secret.
 */
export function getTestAccountPassword(): string {
    const password = process.env[kPasswordEnvVar];
    if (password) return password;
    if (process.env.CI)
        throw new Error(
            `${kPasswordEnvVar} is not set, so this run cannot sign in to dev.bloomlibrary.org ` +
                `as ${kTestAccountEmail}. On CI this is a missing BloomBooks organization secret.`
        );
    test.skip(
        true,
        `${kPasswordEnvVar} is not set. Set it from the team's password manager to run the ` +
            `tests that sign in to dev.bloomlibrary.org as ${kTestAccountEmail}.`
    );
    // test.skip throws to stop the test, so this is never reached.
    throw new Error("test.skip did not stop the test.");
}

/**
 * Sign the page in as the test account, the way a person does: the user menu's Sign In item, then
 * FirebaseUI's email and password form. Returns once the header shows the signed-in user menu with
 * the test account's email, which the site does only after both Firebase and the parse server
 * accepted the login. The page may be on any of the site's pages; it stays there.
 *
 * Without the password, the test is skipped on a developer's machine, and fails on CI.
 */
export async function signInAsTestAccount(page: Page): Promise<void> {
    const password = getTestAccountPassword();

    await page.locator("[aria-controls='login-menu']").click();
    await page.locator("#login-menu").getByRole("menuitem").click();
    // FirebaseUI's own class names: its text follows the browser's language, its classes do not.
    await page.locator(".firebaseui-idp-password").click();
    await page.locator("input[name=email]").fill(kTestAccountEmail);
    await page.locator(".firebaseui-id-submit").click();
    await page.locator("input[name=password]").fill(password);
    await page.locator(".firebaseui-id-submit").click();

    const userMenuButton = page.locator("[aria-controls='logout-menu']");
    await expect(
        userMenuButton,
        `The site did not show a signed-in user after signing in as ${kTestAccountEmail}`
    ).toBeVisible({ timeout: 30_000 });
    await userMenuButton.click();
    await expect(page.locator("#logout-menu")).toContainText(kTestAccountEmail);
    await page.keyboard.press("Escape");
    await expect(page.locator("#logout-menu")).toBeHidden();
}
