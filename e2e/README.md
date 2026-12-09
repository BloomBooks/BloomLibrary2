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
server, signed in as the test account (as any user may write a book of their own), and deletes
every book that the test made when the test ends, whether it passed or not. Before a test makes
books, the fixture also deletes any that a stopped run left behind (books that the test account
made more than half an hour earlier). Every made book's title starts with "E2E test book", unless
the test gives it another, and its record's `updateSource` is "BloomLibrary2 e2e test". Dev's
harvester leaves a made book alone: the book stays out of circulation until its record is filled
in, and then claims a harvester version that no harvester has reached, so the state that the test
set is the one that the site sees.

The site and its servers then treat the book as any other, so the site's own code runs. A made book
gets its files in one of two ways:

- **Borrowed from a harvested book.** `devBooks.findHarvestedBookWithPdf()` finds a book on dev that
  the harvester processed, that has the PDF that Bloom uploads, and that someone other than the test
  account uploaded. `devBooks.make({ filesFrom: thatBook, ... })` points the made book at its files,
  so that its thumbnail, PDF and READ view are real. `missingFontNotice.e2e.ts` does this.
- **Served by the test.** A book whose `baseUrl` is `testBookBaseUrl(bookInstanceId)` names a
  folder on S3 that holds nothing, and `serveTestBook` in `helpers/harvestedFiles.ts` answers the
  browser's requests for its harvested files from a book in `testBooks/`. Use this when no book on
  dev has what the test needs, such as the links in `testBooks/links`. `readViewLinks.e2e.ts` does
  this.

Making a book needs the test account's password, like signing in does: without it, the test is
skipped on a developer's machine and fails on CI.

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

### The test account's password

Tests that sign in do so as `e2e-tester@example.org`, an ordinary account with no role on dev, the
same one that BloomDesktop's end-to-end tests use. Its password is in the environment variable
`BLOOM_E2E_TESTER_EMAIL_BLORG_PASSWORD`: set it in your User environment from the team's password
manager. Without it, those tests are skipped on your machine. On CI it is the BloomBooks
organization secret of the same name, and a run without it fails those tests, so that a missing
secret is seen.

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
| `fixtures.ts` | `test` and `expect`, with the guard that keeps every test off production's books, and the `devBooks` fixture: `make(state)`, which writes a book on dev in that state and deletes it after the test, and `findHarvestedBookWithPdf()`. |
| `helpers/account.ts` | `signInAsTestAccount(page)`, which signs in through the user menu and FirebaseUI's email form, and skips the test when the password is not set. |
| `helpers/book.ts` | `findFirstSearchResult(page, text)`, a book's id; `giveBookTitle(page, bookId, title)`, which makes the site see a book with that title; `getBookPageTitle(page)`. |
| `helpers/devBooks.ts` | What `devBooks` uses: signing in to dev's parse server as the test account, and writing, finding and deleting books there. |
| `helpers/harvestedFiles.ts` | `testBookBaseUrl(bookInstanceId)`, a `baseUrl` that names an empty folder; `serveTestBook(context, book)`, which answers the browser's requests for that book's harvested files from a book in `testBooks/`; `kTestBookShow`, the `show` field of such a book. |
| `helpers/grid.ts` | `withGridQuery(page, action)`, which returns the page of books that the grid's next query brought; `giveNextGridPageTags(page, tags)`, which gives the first books of that page those tags; `getColumnValues(page, heading)`, each row's book id and its cell in that column; `chooseColumnFilter(page, heading, choice)`; `getMatchingBooksCount(page)`; `expectColumnShown(page, heading)`. |

## The tests

| File | Manual test case |
| --- | --- |
| `titleLineBreaks.e2e.ts` | 217, Enter & Shift-Enter in Title → Spaces on blorg |
| `gridLevel.e2e.ts` | 732, Level Column and Filter on the Grid |
| `myBooksPermission.e2e.ts` | 107, My Books Permission Notice |
| `missingFontNotice.e2e.ts` | 140, Unknown Font Harvest Fails |
| `readViewLinks.e2e.ts` | 832, Navigation Buttons and Hyperlinks: its Bloom Library sections (Harvester, Reharvest an Older Book) |
