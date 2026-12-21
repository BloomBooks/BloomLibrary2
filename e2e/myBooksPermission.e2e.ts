import { expect, test } from "./fixtures";
import { signInAsTestAccount } from "./helpers/account";

// Test case 107, "My Books Permission Notice":
// https://app.notion.com/p/My-Books-Permission-Notice-3f24bb19df1281b5b597e2a5b1711e53
//
// A regular user who opens one of their own books from My Books sees "You have permission to
// modify this book". On a book that someone else uploaded, the notice is hidden.
//
// The case's setup also lists Collection Editor and Moderator accounts, but its steps check only
// the regular user. The test account is a regular user, and the book that it owns is one that the
// test makes on dev, so My Books has a book to show whatever dev holds.

const kPermissionNotice = "You have permission to modify this book";

test("My Books opens the user's book with the permission notice, which another's book hides", async ({
    page,
    devBooks,
}) => {
    const othersBook = await devBooks.findHarvestedBookWithPdf();
    const myBook = await devBooks.make({ filesFrom: othersBook });

    await page.goto("/");
    await signInAsTestAccount(page);
    await page.locator("[aria-controls='logout-menu']").click();
    await page.getByRole("menuitem", { name: "My Books" }).click();
    await expect(page).toHaveURL(/\/my-books/);

    await page
        .getByRole("link", { name: myBook.title })
        .first()
        .click({ timeout: 30_000 });
    await expect(page).toHaveURL(new RegExp(`/book/${myBook.id}`));
    await expect(
        page.getByRole("heading", { name: kPermissionNotice })
    ).toBeVisible({ timeout: 30_000 });

    // The notice shows for the book's uploader, or when the Bloom API says that the signed-in user
    // may change the book. So wait for the site's question to the API to end before checking that
    // the notice is hidden. (The API refuses requests from dev.localhost, so in this suite the
    // question fails and the notice can come only from the uploader check.)
    const permissionsQuestion = page.waitForRequest(
        (request) =>
            request.url().includes(`/books/${othersBook.id}:permissions`),
        { timeout: 30_000 }
    );
    await page.goto(`/book/${othersBook.id}`);
    await (await permissionsQuestion).response();
    // The page has loaded the book once its title shows.
    await expect(page.locator("h1").first()).toBeVisible({ timeout: 30_000 });
    await expect(
        page.getByRole("heading", { name: kPermissionNotice })
    ).toHaveCount(0);
});
