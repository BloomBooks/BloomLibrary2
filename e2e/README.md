# Bloom Library's end-to-end tests

These Playwright tests run this checkout's site in a browser and check what a person would see and
do: search, open a book, sign in, use the grid. They are where Bloom Library's manual test cases
(the "Test Case Runs" database in Notion) become automated tests.

## What they run against

The tests run the site in Vite's dev server (port 5175) and open it as `http://dev.localhost:5175`.
The site picks its database from its hostname (`getDataSourceForHostname` in
`src/connection/DataSource.ts`): a hostname that starts with `dev` uses dev.bloomlibrary.org's parse
server and books, and any other, `localhost` included, uses production's. Browsers resolve
`dev.localhost` to this machine, so the tests get the local site with dev's data.

They never read or change production's books. `fixtures.ts` refuses a run whose base address the
site would serve with production's data, and fails any test whose browser asks production's parse
server for anything (it aborts those requests too) or asks the Bloom API about books without the
`env=dev` that marks dev's. The site's reading statistics come from production on dev as well, and
the guard leaves those alone.

dev.bloomlibrary.org's books change as people use it, so a test does not count on finding a given
book there. A test that reads takes any book (the first search result, say) and works out what the
page should show from the data that the server sent, as `gridLevel.e2e.ts` does. A test that needs
books with particular data gives the site that data for books that it found, with `giveBookTitle`
in `helpers/book.ts` or `giveNextGridPageTags` in `helpers/grid.ts`. Each changes the server's
answer in the browser and writes nothing to the server. What the server itself works out, such as
which books a filter finds, has to come from dev's own books.

### Books that a test makes on dev

A test that needs a book in a particular state (owned by the signed-in user, harvested, or with a
harvest that failed in a particular way) makes it, rather than uploading one from Bloom and waiting
for dev's harvester. The `devBooks` fixture in `fixtures.ts` writes the book's record on dev's parse
server, signed in as the test account, or as another of the accounts below when the test names one
as the book's owner (as any user may write a book of their own), and deletes
every book that the test made when the test ends, whether it passed or not. Before a test makes
books as an account, the fixture also deletes any of that account's books that a stopped run left
behind (books that it made more than half an hour earlier). Every made book's title starts with "E2E test book", unless
the test gives it another, and its record's `updateSource` is "BloomLibrary2 e2e test". Dev's
harvester leaves a made book alone: the book stays out of circulation until its record is filled
in, and then claims a harvester version that no harvester has reached, so the state that the test
set is the one that the site sees.

The site and its servers then treat the book as any other, so the site's own code runs. A made book
gets its files in one of two ways:

- **Borrowed from a harvested book.** `devBooks.findHarvestedBookWithPdf()` finds a book on dev that
  the harvester processed, that has the PDF that Bloom uploads, and that none of the test
  accounts (this suite's or BloomDesktop's) uploaded. `devBooks.make({ filesFrom: thatBook, ... })` points the made book at its files,
  so that its thumbnail, PDF and READ view are real. `missingFontNotice.e2e.ts` does this.
- A made book can carry tags (`devBooks.make({ tags: [...] })`), such as
  `bookshelf:e2e-test-bookshelf`, which puts it on the collection editor's bookshelf.
- **Served by the test.** A book whose `baseUrl` is `testBookBaseUrl(bookInstanceId)` names a
  folder on S3 that holds nothing, and `serveTestBook` in `helpers/harvestedFiles.ts` answers the
  browser's requests for its harvested files from a book in `testBooks/`. Use this when no book on
  dev has what the test needs, such as the links in `testBooks/links`. `readViewLinks.e2e.ts` does
  this.

Making a book needs its owner's password, like signing in does: without it, the test is skipped
on a developer's machine and fails on CI.

### What the Bloom API answers the suite's site

The Bloom API (api.bloomlibrary.org) lets only the site's own origins read its answers, so it
refuses the suite's `dev.localhost` site. A question that the site asks the API with the user's
token, such as which rights the user has on a book, therefore fails in the suite, and the site acts
as if the user had none. A test that needs the API's answer about a book's permissions calls
`letSiteAskBloomApiAboutPermissions(context)` in `helpers/bloomApi.ts`, which sends that question
to the API from the test's own process and hands the API's real answer to the page.

## Running them

```sh
pnpm install
pnpm test:e2e:install-browser           # once per machine
pnpm test:e2e                           # all of them
pnpm test:e2e gridLevel                 # the files whose names contain "gridLevel"
pnpm test:e2e --headed                  # watch them run
```

The run starts the dev server itself, or uses one already on port 5175. A test that fails keeps its
trace and screenshot in `test-results/`; open the trace with
`pnpm exec playwright show-trace <its trace.zip>`. Give each run its own output folder when you
want to keep its evidence (`pnpm test:e2e --output <folder>`), since every run empties the one it
writes to.

### The test accounts' passwords

Tests that sign in do so as one of these accounts on dev, the same ones that BloomDesktop's
end-to-end tests use (`helpers/account.ts`):

| Account | Role on dev | Its password's environment variable |
| --- | --- | --- |
| `e2e-tester@example.org` (`tester`) | none: an ordinary user. Most tests use it. | `BLOOM_E2E_TESTER_EMAIL_BLORG_PASSWORD` |
| `e2e-moderator@example.org` (`moderator`) | moderator, which Bloom Library also calls staff | `BLOOM_E2E_MODERATOR_BLORG_PASSWORD` |
| `e2e-collection-editor@example.org` (`collectionEditor`) | editor of the Contentful collection of the bookshelf `e2e-test-bookshelf` | `BLOOM_E2E_COLLECTION_EDITOR_BLORG_PASSWORD` |

Set each password in your User environment from the team's password manager. Without one, the tests
that sign in as that account are skipped on your machine. On CI each is the BloomBooks organization
secret of the same name, which `.github/workflows/e2e.yml` passes to the tests, and a run without it
fails those tests, so that a missing secret is seen.

## CI

`.github/workflows/e2e.yml` runs the suite on every pull request from a branch of this repository
(a pull request from a fork gets no secrets, so the workflow skips it). The tests run one at a
time (`workers: 1`). A new push to a branch cancels that branch's run that is still going. The
report and the evidence of any failure are the run's `e2e-report` artifact.
To run it on a branch without a pull request, start the workflow by hand (`workflow_dispatch`).

## Adding a test

1. Name the file `<what it checks>.e2e.ts` in this folder. (`.e2e.ts`, not `.spec.ts` or
   `.test.ts`, which Vitest would try to run.)
2. Import `test` and `expect` from `./fixtures`, never from `@playwright/test`, so that the guard
   against production runs for your test.
3. For a manual test case, put the case's number, title and Notion link in a comment at the top, and
   check each of its "Verify" lines.
4. Go through the site as a person does (clicks, typing) for the steps, and check the result from
   what the page shows. Where what it should show depends on dev's data, work it out from the data
   that the server sent (`withGridQuery` in `helpers/grid.ts` gives a grid's page of books).
5. Do not wait for a fixed time. Wait for what the page will show (`expect(...).toBeVisible()`,
   `expect.poll(...)`) or for the response that brings it (`page.waitForResponse`).
6. Before you are done, break the code that your test checks (one line, by hand) and see the test
   fail with a message that says what went wrong. Then put the code back.
7. Run it at least three times in a row: `pnpm test:e2e <file> --repeat-each 3`.

## Helpers

| File | What it has |
| --- | --- |
| `devSite.ts` | The suite's address (`dev.localhost:5175`), and each data source's parse server. |
| `fixtures.ts` | `test` and `expect`, with the guard that keeps every test off production's books, and the `devBooks` fixture: `make(state, owner?)`, which writes a book on dev in that state, owned by `tester` or the account named, and deletes it after the test, and `findHarvestedBookWithPdf()`. |
| `helpers/account.ts` | `signInAs(page, account)`, which signs in as one of the test accounts through the user menu and FirebaseUI's email form, and skips the test when its password is not set; `signInAsTestAccount(page)` for `tester`; `kCollectionEditorBookshelf`. |
| `helpers/bloomApi.ts` | `letSiteAskBloomApiAboutPermissions(context)`, which lets the page get the Bloom API's answer about a book's permissions. |
| `helpers/book.ts` | `findFirstSearchResult(page, text)`, a book's id; `giveBookTitle(page, bookId, title)`, which makes the site see a book with that title; `getBookPageTitle(page)`. |
| `helpers/devBooks.ts` | What `devBooks` uses: signing in to dev's parse server as the test account, and writing, finding and deleting books there. |
| `helpers/harvestedFiles.ts` | `testBookBaseUrl(bookInstanceId)`, a `baseUrl` that names an empty folder; `serveTestBook(context, book)`, which answers the browser's requests for that book's harvested files from a book in `testBooks/`; `kTestBookShow`, the `show` field of such a book. |
| `helpers/grid.ts` | `withGridQuery(page, action)`, which returns the page of books that the grid's next query brought; `giveNextGridPageTags(page, tags)`, which gives the first books of that page those tags; `getColumnValues(page, heading)`, each row's book id and its cell in that column; `chooseColumnFilter(page, heading, choice)`; `getMatchingBooksCount(page)`; `expectColumnShown(page, heading)`. |

## The tests

| File | Manual test case |
| --- | --- |
| `downloadForEditingPermissions.e2e.ts` | 108, Download for Editing Permissions |
| `titleLineBreaks.e2e.ts` | 217, Enter & Shift-Enter in Title → Spaces on blorg |
| `gridLevel.e2e.ts` | 732, Level Column and Filter on the Grid |
| `myBooksPermission.e2e.ts` | 107, My Books Permission Notice |
| `missingFontNotice.e2e.ts` | 140, Unknown Font Harvest Fails |
| `readViewLinks.e2e.ts` | 832, Navigation Buttons and Hyperlinks: its Bloom Library sections (Harvester, Reharvest an Older Book) |
| `googleTranslate.e2e.ts` | 694, BL-15339 - Google Translate on blorg: the site with its text nodes replaced as Google Translate replaces them (Chrome's own translation stays for a person) |
| `staffControlsTags.e2e.ts` | 695, BL-15324 - Staff Controls tag save |
