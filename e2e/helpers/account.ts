import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

// Signing the site in as the suite's test account on dev.bloomlibrary.org.
//
// The account is the one that BloomDesktop's end-to-end suite signs in as
// (src/BloomE2E/helpers/bloomLibraryAccount.ts in BloomBooks/BloomDesktop): an ordinary account,
// with no moderator or other role, that exists only for tests. Its email is not secret, so it is
// written here, where a reader can see which account a test uses. Its password is kept out of the
// source, in the environment variable below: a User environment variable on a developer's
// machine, from the team's password manager, and a repository secret in CI.

export const kTestAccountEmail = "e2e-tester@example.org";

export const kPasswordEnvVar = "BLOOM_E2E_TESTER_EMAIL_BLORG_PASSWORD";

/**
 * Skip the current test when the test account's password is not set, but only off CI. On CI a
 * missing password is a missing repository secret, so the test fails there and the gap is seen.
 * Call it at the top of every test that signs in.
 */
export function skipIfNoTestAccountPassword(): void {
    if (process.env[kPasswordEnvVar]) return;
    if (process.env.CI)
        throw new Error(
            `${kPasswordEnvVar} is not set, so this run cannot sign in to dev.bloomlibrary.org as ` +
                `${kTestAccountEmail}. On CI this is a missing repository secret; add it.`
        );
    test.skip(
        true,
        `${kPasswordEnvVar} is not set. Set it from the team's password manager to run the tests ` +
            `that sign in to dev.bloomlibrary.org as ${kTestAccountEmail}.`
    );
}

/**
 * Sign the page in as the test account, the way a person does: the user menu's Sign In item, then
 * FirebaseUI's email and password form. Returns once the header shows the signed-in user menu with
 * the test account's email, which the site does only after both Firebase and the parse server
 * accepted the login. The page may be on any of the site's pages; it stays there.
 */
export async function signInAsTestAccount(page: Page): Promise<void> {
    const password = process.env[kPasswordEnvVar];
    if (!password)
        throw new Error(
            `${kPasswordEnvVar} is not set; call skipIfNoTestAccountPassword first.`
        );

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
