import { expect, test } from "./fixtures";
import {
    fillSignInForm,
    getSignedInEmail,
    signInAs,
    testAccountEmail,
} from "./helpers/account";
import {
    closeLoginForEditorMessage,
    getLoginForEditorMessage,
    kFakeBloomPort,
    openLoginForEditor,
    watchCallsToBloom,
} from "./helpers/loginForEditor";

// Signing in from Bloom: Bloom opens `/login-for-editor?port=<its port>`, the person signs in, and
// the page tells that Bloom who signed in. No Bloom runs here: the test answers in Bloom's place
// and checks what the page sent it. On dev.bloomlibrary.org, with the ordinary test account.

test("Signing in from Bloom tells Bloom who signed in, then offers My Books", async ({
    page,
}) => {
    const callsToBloom = await watchCallsToBloom(page, kFakeBloomPort);
    await openLoginForEditor(page, kFakeBloomPort);
    await fillSignInForm(page, "tester");

    expect(await getLoginForEditorMessage(page)).toBe(
        "You successfully logged in! You can now return to Bloom and upload your book."
    );
    const calls = callsToBloom();
    expect(calls.map((call) => call.endpoint)).toEqual(["login"]);
    expect(calls[0].body).toEqual({
        email: testAccountEmail("tester"),
        sessionToken: expect.stringMatching(/^r:/),
        userId: expect.stringMatching(/^\w{10}$/),
        photoUrl: null,
    });
    expect(await closeLoginForEditorMessage(page)).toBe("/my-books");
});

test("Signing in from Bloom says that it failed when Bloom does not take the login", async ({
    page,
}) => {
    await watchCallsToBloom(page, kFakeBloomPort, "fail");
    await openLoginForEditor(page, kFakeBloomPort);
    await fillSignInForm(page, "tester");
    expect(await getLoginForEditorMessage(page)).toBe(
        "Log in failed. Please try again."
    );
});

test("Bloom's log out signs the person out and brings Bloom to the front", async ({
    page,
}) => {
    const callsToBloom = await watchCallsToBloom(page, kFakeBloomPort);
    await page.goto("/");
    await signInAs(page, "tester");

    await openLoginForEditor(page, kFakeBloomPort, "logout");
    expect(await getLoginForEditorMessage(page)).toBe(
        "You have successfully logged out."
    );
    await expect
        .poll(() => callsToBloom().map((c) => c.endpoint))
        .toEqual(["bringToFront"]);
    expect(await closeLoginForEditorMessage(page)).toBe("/");
    expect(await getSignedInEmail(page)).toBeUndefined();
});
