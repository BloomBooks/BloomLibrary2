# Bloom Library's end-to-end tests

These Playwright tests run this checkout's site in a browser and check what a person would see and
do: search, open a book, sign in, use the grid. They are where Bloom Library's manual test cases
(the "Test Case Runs" database in Notion) become automated tests.

## What they run against

A test runs the site against one of two things:

- **dev.bloomlibrary.org's servers**, as described below. Use them when the test is about what the
  real services do: which books a Parse query finds, signing in, saving a change, the harvester's
  files.
- **The fake library** (see "The fake library" below), which answers every request to Parse,
  Contentful, S3 and the Bloom API's reading statistics from data that the test declares. Use it when the test is about what a page
  does with the data, such as how a collection with a given layout and settings shows its books.
  Such a test needs no password, and no network beyond the local dev server.

### dev.bloomlibrary.org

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
- A made book can be a draft or out of circulation (`devBooks.make({ draft: true })`,
  `devBooks.make({ inCirculation: false })`), which the site lists nowhere. `collectionPageOnDev.e2e.ts`
  makes one of each.
- **Served by the test.** A book whose `baseUrl` is `testBookBaseUrl(bookInstanceId)` names a
  folder on S3 that holds nothing, and `serveTestBook` in `helpers/harvestedFiles.ts` answers the
  browser's requests for its harvested files from a book in `testBooks/`. Use this when no book on
  dev has what the test needs, such as the links in `testBooks/links` or the quiz in `testBooks/quiz`. `readViewLinks.e2e.ts` does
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

## The fake library

A test that asks for the `fakeLibrary` fixture runs the site with no real server behind it. The
test declares the collections, books and languages that the library holds, with the builders in
`fakeLibrary/data.ts`, and the fixture answers every request that the browser makes to Parse,
Contentful, the books' files on S3 and the Bloom API's reading statistics from that data, using
Playwright's routing. The site's code
does not change and cannot tell the difference.

```ts
test("...", async ({ page, fakeLibrary }) => {
    const english = fakeLanguage("en", "English");
    fakeLibrary.add({
        collections: [
            fakeCollection({
                urlKey: "my-test-collection",
                layout: "by-language",
                filter: { tag: "bookshelf:my-test-collection" },
            }),
        ],
        books: [
            fakeBook({
                title: "Cat",
                languages: [english],
                tags: ["bookshelf:my-test-collection"],
            }),
        ],
    });
    await openCollectionPage(page, "my-test-collection");
    ...
});
```

- **The builders fill in what the test does not care about.** `fakeBook` makes a harvested book in
  circulation, with a BloomPUB (`hasBloomPub`), with its own image hash, eight pages, and a `createdAt` one minute after the book
  made before it (so the last book made is the newest). The language table holds the languages
  that the books are in, and gives each the number of books in it unless the test gave
  `fakeLanguage` a `usageCount`. The tag table holds every tag of every book, as the real one does.
  The site shows no language (the home page's language chooser stays at "Loading...") until the
  tag table holds a tag, which the real one always does, so a test that looks at languages gives
  its books a tag, such as a topic.
- **Contentful's answers have Contentful's own format**, copied from real answers: the entries,
  with the entries and assets that they link to in `includes`. Every fake space also holds the
  collection layouts and the default banners. A test can declare a banner of its own
  (`fakeBanner`, named by `fakeCollection`'s `banner`, with a background picture and its credits and a
  logo, which the fake answers with a placeholder image) and a page of the site's own content
  (`fakeContentfulPage`, `/page/.../<urlKey>`). The home page is the collection "root.read",
  and its language chooser is a child collection with the urlKey "language-chooser"
  (`homePage.e2e.ts`). (`fakeLibrary/contentfulQuery.ts`)
- **Parse's queries are run, not canned.** The fake applies each query's `where` (and `count`,
  `limit`, `skip`, `order`, `include`, with a path of fields such as `books.title`, `keys`) to the declared records, so a page's book query, its
  count query and the language list agree, whatever the page asks. It supports the operators that
  the site sends; a query with another one fails the test and names it, and that is the place to
  add it. `fakeLibrary/parseQuery.test.ts` tests it. (`fakeLibrary/parseQuery.ts`)
- **A book's page runs on it** (`/book/<id>`): its related books are the groups that the test
  declares (`relatedBooks` in `fakeLibrary.add`), its uploader is the account that `fakeBook`'s
  `uploader` names (a record of Parse's `_User` class), and the book's own statistics (`book`) are
  the rows that the test declares, like the others'. A page of the books that share a book's images
  (`/bookHash:<hash>`) needs the collection "[Template Bookhash Collection]", as Contentful has it.
- **The reading statistics are the rows that the test declares** for each endpoint
  (`readingStats` in `fakeLibrary.add`, with builders such as `fakeDailyReaderSessions`, `fakeCityReads` and
  `fakeBookReadingStats`), in the API's own format. The fake answers each endpoint with its rows
  whatever the filter; an endpoint with none declared answers with no rows.
- **The site's own text in other languages** comes from the translations that the test declares
  (`siteTranslations` in `fakeLibrary.add`, each string's id and its translation, by language). The
  fake answers the site's requests for its translation files (`/translations/<language>/...`) with
  them, and a language with none has no files, so the site stays in English. A test chooses the
  browser's language with `test.use({ locale })` (`siteLanguage.e2e.ts`).
- **Embedding settings** (`embeddingSettings` in `fakeLibrary.add`, made with
  `fakeDomainEmbeddingSettings` and `fakeEmbeddingSettings`) are the Contentful entries that let
  another site show a collection in a frame (`embedding.e2e.ts`).
- **A book has no review comments.** Once READ tells bloom-player who is reading a draft, the
  player asks bloom-core-supabase's `reviewComments` function for the book's comments; the fake
  answers that it has none, and refuses any request that would write one.
- **A request that the fake cannot answer fails the test**, which lists its URL and the reason: an
  unknown Parse class or operator, a Contentful query parameter, a book file other than a
  thumbnail, any write that the test did not turn on (see "Changing books" below), and any request
  to another server. So a page that starts depending on
  something new is noticed, rather than becoming flaky. Requests for analytics, error reporting
  and web fonts are blocked without failing the test.
- **The fake never reads or writes the real servers.** In particular, nothing a test declares
  reaches production's or dev's Contentful or Parse.

### A made-up user

`fakeLibrary.signIn(fakeUser({ moderator: true }))` makes every page that the browser opens from
then on start signed in as a made-up user, as a browser does that a person signed in on: the
fixture stores the user where Firebase keeps a signed-in user, and the fake answers Firebase's
lookup of that user, Parse's login (`functions/bloomLink`, `users`), which gives the site a
made-up session token, and Parse's question whether the user is a moderator (`roles`). The
site's own sign-in code runs unchanged. No real server knows the user: its email is at
`example.invalid`, its tokens are made up, and no test reads or uses any account's password. A
request that escaped the fake would therefore carry no right to change anything.

### Changing books

The fake refuses every write. A test of a page that changes books, such as
`bulkEdit.e2e.ts`, turns on writes with `fakeLibrary.acceptBookWrites()`. From then on the
fake accepts a PUT of a book's record only when the book is one that the test declared and
the request carries the signed-in made-up user's session token; it changes the fake's own copy
of the book in the test's memory, and any other write still fails the test.
`fakeLibrary.savedBook(book)` gives the book as the fake holds it now, and
`fakeLibrary.bookWrites()` every change that it accepted. The fake still blocks every request
to any server but the local dev server, so nothing that such a test does reaches a real
database. A test that turns on writes blocks service workers (`test.use({ serviceWorkers:
"block" })`), since Playwright's routes may not see a service worker's requests;
`acceptBookWrites` refuses to turn them on otherwise. `fakeLibraryWrites.e2e.ts` checks this
guard: with writes on, a write to a Parse server that the fake does not stand in for is
blocked and reported, and so is a write without writes on, a write of a book that the test
did not declare, and a write without the made-up user's session token. A test of the fake
itself takes the problems that it expects with `fakeLibrary.takeProblems()`, so that they do
not fail it.

To find out what a page asks for before testing it on the fake library, record its requests
against dev (Playwright's `page.on("requestfinished")`), and give the fake whatever it lacks.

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
   against production runs for your test, and so that it can ask for `fakeLibrary` or `devBooks`.
   Decide which it runs against (see "What they run against").
3. For a manual test case, put the case's number, title and Notion link in a comment at the top, and
   check each of its "Verify" lines.
4. Go through the site as a person does (clicks, typing) for the steps, through the helpers (see
   "Every step is a helper call"), and check the result from what the page shows. Where what it should show depends on dev's data, work it out from the data
   that the server sent (`withGridQuery` in `helpers/grid.ts` gives a grid's page of books).
5. Do not wait for a fixed time. Wait for what the page will show (`expect(...).toBeVisible()`,
   `expect.poll(...)`) or for the response that brings it (`page.waitForResponse`).
6. Before you are done, break the code that your test checks (one line, by hand) and see the test
   fail with a message that says what went wrong. Then put the code back.
7. Run it at least three times in a row: `pnpm test:e2e <file> --repeat-each 3`.
8. Update the rows of `COVERAGE.md` that the test checks: their state, and the test's file and
   what it asserts.

## Every step is a helper call

This suite will grow to many tests. It stays maintainable only if the knowledge of how to do each
thing on Bloom Library's pages lives in exactly one place. A test says what happens; the helpers in
`helpers/` say how.

A test spells out nothing that is not the behavior it measures. If a test has to open a language's
card on the way to what it checks, it calls `openCollectionCard(...)`; it does not find the card,
click it and wait for the next page. When the page changes how that works, one helper changes, and
every test that opens a card keeps working. The same holds for the step that is under test.

### When you write a test

1. **Look for the helper before you write a step.** There is one module per kind of page (see the
   Helpers table below). Read the header comment of the module for your page, then search the
   folder for the concept.
2. **If a helper nearly fits, extend it.** Add a parameter or an option. Do not copy the helper
   into your test and change one line.
3. **If no helper exists, write one in `helpers/`, in the same PR.** Put it in the module for its
   page, or start a module when the page is new. Do this even when yours is the only test that
   needs it today.
4. **Selectors, API paths and the site's quirks live only in helpers.** A test contains no CSS
   selector, no address of a server's API, and no retry loop of its own. To read the page's state
   for an assertion, call a reading helper such as `getBookRows`, and assert on it with
   `expect.poll`, since the page fills in as its queries come back.
5. **A sequence that appears twice is a helper.** Two tests, or two places in one test, that do
   the same three lines get one function. This includes sequences that only build a start state.
6. **A repeated expected value gets a name.** When the same literal appears more than twice in a
   file, make it a constant or a small builder at the top of the file.
7. **A function in a test file is fine only for that file's own knowledge**, such as the shape of
   the one collection the file builds. The moment it encodes how to drive the site, it moves to
   `helpers/`.

### What a helper must do

- **Named for the user's intent, in the words the page uses.** `openCollectionCard`,
  `getBookRows`; not `clickThirdLink`.
- **Takes `page` first, then what varies.** Nothing test-specific inside: no book titles, no
  language lists, no counts baked in.
- **Waits for its own result before it returns.** `openCollectionCard` returns when the card's
  page shows its collection. A caller never adds a wait after a helper call.
- **Fails with a message that names what the page offered instead.** When the card asked for is
  not there, the error lists the cards that are.
- **Carries a doc comment** that says which user action it stands for, and names any quirk it
  absorbs.
- **Never sleeps for a fixed time.**

### Layers

Dependencies point down only:

1. **Fixtures and the fake library**: `fixtures.ts`, `devSite.ts`, `fakeLibrary/`. They set up
   what a test runs against.
2. **One module per kind of page** in `helpers/`, such as `collectionPage.ts` and `grid.ts`.
3. **Tests**, which call helpers and builders, and nothing lower.

### When you change a helper, or a page that a helper drives

Search the tests for the helper's name and run every test that calls it before you open the PR.
When you change markup that a helper reads, update the helper in the same PR.

## Helpers

| File | What it has |
| --- | --- |
| `devSite.ts` | The suite's address (`dev.localhost:5175`), and each data source's parse server. |
| `fixtures.ts` | `test` and `expect`, with the guard that keeps every test off production's books, and the `devBooks` fixture: `make(state, owner?)`, which writes a book on dev in that state, owned by `tester` or the account named, and deletes it after the test, and `findHarvestedBookWithPdf(wanted?)`, which can ask for a book whose name has a space, or whose ePUB and BloomPUB may be downloaded. |
| `helpers/account.ts` | `signInAs(page, account)`, which signs in as one of the test accounts through the user menu and FirebaseUI's email form, and skips the test when its password is not set; `signInAsTestAccount(page)` for `tester`; `fillSignInForm(page, account)`, the sign-in dialog that the site shows by itself or from another button; `signOut(page)`, the user menu's Log Out; `getUserMenuItems(page)`, `getSignedInEmail(page)` and `isAvatarShown(page)`, what the header's user menu shows; `watchServerLogin(page)`, the session that the server gives the site at the next sign-in; `openMyBooks(page)`; `kCollectionEditorBookshelf`. |
| `fakeLibrary/` | The fake library (see "The fake library" above): `data.ts`, its builders `fakeLanguage`, `fakeBook`, `fakeCollection` (whose `childCollections` and `banner` are linked as Contentful links them), `fakeBanner`, `fakeContentfulPage` (with Markdown, or rich text from `fakeRichText`), `fakeDomainEmbeddingSettings`, `fakeEmbeddingSettings`, `fakeUser` (a made-up user to sign in), and the reading statistics rows `fakeDailyReaderSessions`, `fakeCityReads`, `fakeBookReadingStats`; `fakeLibrary.ts`, which answers the browser's requests; `parseQuery.ts` and `contentfulQuery.ts`, which run a query on the declared data. `fixtures.ts` gives it to a test as `fakeLibrary`. |
| `helpers/bulkEditPage.ts` | The Bulk Edit page: `openBulkEditPage(page, search?)`, whose search filters the grid and so the books that an operation changes; `runBulkEdit(page, edit)`, which chooses the operation, ticks the panel's checkbox that the edit names, arms the panel, types the value and presses the button, and returns when the page has finished; `prepareBulkEdit(page, edit)`, the same without pressing the button; `isBulkEditActionEnabled(page)`; `getBulkEditFilterWarning(page)`; `getBulkEditNotice(page)`, the notice that the page shows in place of the panel to anyone but a moderator; `isBulkEditOperationChooserShown(page)`. |
| `helpers/parseWrites.ts` | For tests of the fake library: `sendBookChangeFromPage(page, request)`, which sends a change of a book from the page as the site does, to the fake's Parse server or another host, and returns what became of it; `bookChangeUrl(request)`. |
| `helpers/bloomApi.ts` | `letSiteAskBloomApiAboutPermissions(context)`, which lets the page get the Bloom API's answer about a book's permissions; `letSiteDeleteBooksThroughBloomApi(context)`, which lets the page's Delete reach the API. |
| `helpers/bookOwnerControls.ts` | A book's page as its owner sees it: `openBookPageAsSignedInUser(page, bookId)`, which returns the Bloom API's answer about the user's permissions once the page has applied it; `openBookPage(page, bookId)`; `isPermissionNoticeShown(page)`; `isMarkedDraft(page)` and `markDraft(page, draft)`; `openFormatsPanel(page)`, `getFormatChoices(page)` and `chooseFormatVisibility(page, format, choice)`; `getOfferedFormats(page)`, which of READ, the Translate button and the PDF, ePUB and BloomPUB downloads the page offers; `isDeleteOffered(page)`, `deleteBookFromItsPage(page, confirm)` and `isBookNotFoundShown(page)`; `watchLinksHandedToBloom(page)`, the bloom:// links that the page hands to Bloom, which it keeps from starting Bloom; `downloadIntoBloomForEditing(page)` and `tryDownloadingAgain(page)`. |
| `helpers/bookPage.ts` | A book's page as anybody sees it: `openBookPageForButtons(page, bookId)`; `openBookPageEmbedded(page, bookId, collection?)`, the page in a frame of another page (under a collection's address when given), as a site that embeds the library shows it; `getBookPageButtons(page or frame)`, which of READ, READ OFFLINE, Get Bloom Reader, Translate and Get this Template it shows, and whether each download icon is offered, disabled or hidden; `getDownloadTooltip(page, format)`; `pressRead(page)`, `pressDownload(page, format)` and `pressTranslate(page)`, each of which returns the alert with which the page refused, or nothing once it went ahead; `goPastDownloadToBloomDialogs(page)`, "Almost there…" and "Here it comes!"; `watchFileDownloads(page, bytes?)`, which answers the downloads (and a request for a file's size) with files of that many bytes, empty unless given, and keeps the addresses asked for; `downloadFile(page, format)`, a real download's name and file; `placeVisitorInCountry(page, code, names?)`, which decides the country that the site finds the visitor in, for a book limited to one country; Report: `catchConcernReports(page)`, which keeps every report that the page sends from reaching the server, `pressReport(page)` and `getReportDialog(page)`, whether the dialog asks the person to sign in or shows the concern form, `signInFromReportDialog(page, account)`, `typeConcern(page, text)`, `sendReport(page)`, the alert that answers Send, and `closeReportDialog(page)`; what the page shows of the book: `openBookPageByAddress(page, bookId, contextLang?)`, which waits for everything that the page asks for after the book's record (so that a reader can tell that something is not shown), `getBookPageHeader(page)` (title, edition, summary, thumbnail, languages, "Picture Book (no text)", "N books that may be translations"), `openMayBeTranslations(page)`, `getBookPageMetadata(page)` (its lines, license, imported source, tags, keywords and related books), `formatDateAsPage(page, iso)`, `getBookPageFeatures(page)`, `getBookPageStats(page)`, `getBookPageNotices(page)` and `isDraftStampShown(page)`. A test that plays a phone sets the user agent for its browser context (`test.use`), which the page reads as it loads. |
| `helpers/appHosted.ts` | The library as Bloom Reader shows it (`/app-hosted-v1/...`): `openAppHostedLanguages(page)` and `getAppHostedLanguages(page)`, the list of languages' count, favorites, "N more languages" and other languages, by code; `typeInAppHostedLanguageSearch(page, text)` and `getAppHostedNoLanguageMessage(page)`; `openAppHostedLanguage(page, code)`, which taps a language's card, and `openAppHostedLanguagePage(page, code)`, by its address; `openAppHostedBookPage(page, langCode, bookId, formats?)`; `getAppHostedDownload(page)`, the Download button's file and size; `pressAppHostedDownload(page)`; `getDetailsOnBloomLibraryLink(page)`. |
| `helpers/embedding.ts` | The library in a frame of another site's page: `openEmbeddedLibrary(page, path, domain?)`, which returns the frame (a `Frame`, which `getBookRows`, `getAllBookTitles` and `getBreadcrumbs` also read) once it shows books, a refusal or the error page; `getEmbeddingRefusal(frame)`, the sentence with which it refuses a collection; `isErrorPageShown(page or frame)`. A book's page in a frame is `openBookPageEmbedded` in `helpers/bookPage.ts`. |
| `helpers/loginForEditor.ts` | Signing in from Bloom (`/login-for-editor`): `watchCallsToBloom(page, port, answer?)`, which answers in Bloom's place and keeps what the page sent it; `openLoginForEditor(page, port, mode?)`; `getLoginForEditorMessage(page)` and `closeLoginForEditorMessage(page)`; `kFakeBloomPort`, a port on which no Bloom listens. |
| `helpers/book.ts` | `findFirstSearchResult(page, text)`, a book's id; `findSearchResults(page, text, count)`, the ids of the first books that a search shows (the text may hold facets, such as `feature:widget`); `giveBookTitle(page, bookId, title)`, which makes the site see a book with that title; `getBookPageTitle(page)`. |
| `helpers/collectionPage.ts` | A collection's page: `openCollectionPage(page, urlKey)`; `getBookRows(page)`, each row's heading and book titles; `getAllBookTitles(page)`; `getBooksAndLanguagesCount(page)`, the banner's "N books in M languages"; `getBookCount(page)`, the page's "N books" (a collection's banner, or the count under the breadcrumbs of a page of part of a collection); `getRowsWithMoreCard(page)` and `openMoreCard(page, heading)`, the "More" card that ends a row with more books than it shows; `getBookRows` and the other readers press a one-line row's Next arrow until it shows its last card, since such a row draws only the cards that have been in view; `getCollectionCards(page)`, each card's label and book count (a by-language-cards page's languages); `openCollectionCard(page, label)`, which presses a one-line row's arrows until the card is in view; `getCollectionHeading(page)`, the name at the top of a collection's banner; `getAllBookIds(page)`, each book's id from its link; `getBookCards(page)`, what each book card shows (its book's id, title, thumbnail and whether it loaded, and its languages, each with the names of its feature icons); `openBookCard(page, bookId)`, which clicks a book's card and returns when its page shows the book; `getBreadcrumbs(page)`, each breadcrumb's text and whether it is a link; `openBreadcrumb(page, label)`; `revealLazyContent(page)`, which a reader of another module calls to have every row and card drawn first; `getCollectionDownloadButtons(page)`, the buttons that download the collection's BloomPUB bundle or Bloom source bundle or get its Alpha Tiles app, and `pressCollectionDownloadButton(page, label)`, the address that pressing one asks for (answered with an empty file); `getScrollTop(page)` and `scrollPageDownBy(page, pixels)`. |
| `helpers/contentfulPage.ts` | A page of the site's own content from Contentful (`/page/.../<urlKey>`): `openContentfulPage(page, address)`, which also takes an old address that leads to one; `getContentfulPage(page)`, the entry's urlKey, the page's heading and its text; `getBrowserTabTitle(page)`; `openLinkInContentfulPage(page, label)`, which says whether the browser loaded the site again for the link; `watchVisitsToDocsSite(page)`, which answers the docs site's pages in its place, and `kReleaseNotesAddress`. |
| `helpers/homePage.ts` | The home page and what it shares with every collection's page: `openHomePage(page)`; `getBanner(page)`, the banner's title and description; the language chooser "Find Books By Language": `getLanguageChooserCards(page)`, each card's link, names and book count, `getLanguageChooserCount(page)`, its "N Languages", `typeInLanguageChooser(page, text)` and `getLanguageChooserMessage(page)`, what it says when no language matches; `isPageNotFoundShown(page)`; `getBannerPictures(page)`, the banner's background picture and logo, by file name, and `getBannerPictureCredits(page)`, the credits that its "Image Credits" button shows. |
| `helpers/header.ts` | The header of every page: `getHeaderTabs(page)` and `getChosenHeaderTab(page)`; `chooseHeaderTab(page, label)`; `clickHeaderLogo(page)`; `getHeaderColor(page)`, the color of the part of the site that the page is in, once the header's fade has ended. |
| `helpers/searchPage.ts` | Searching from the header's search box: `searchFor(page, text)`, which returns when the search's page knows its result, or when the page that the search opens instead (a language's, a feature's) has loaded; `openSearchPage(page, address)`, for a search within a collection, which only an address asks for; `clearSearch(page)`; `getSearchBoxText(page)`; `getPagePath(page)`, the address's path, decoded; `getNoMatchMessage(page)`; `getSearchResultCount(page)`; `isSearchDeeperOffered(page)` and `searchDeeper(page)`; `watchSearchAnswers(page)`, the ids of every book in the answers that the parse server sends to the search page's queries, which a test checks rather than only the cards in view. |
| `helpers/devBooks.ts` | What `devBooks` uses: signing in to dev's parse server as the test account, and writing, finding and deleting books there; `readDevBooks(ids)`, the records of those books with the fields that a search's facets match (leaving out books that another run deleted since a page listed them, and failing when none is left); `isDevBookAtLevel(book, level)`, whether the site's level filter finds the book at that level, and `kLevelTags`; and `sampleDevBooks(count)`, the most recently changed books that the site lists, from which a test takes values that dev's books have; `readDevBookHarvest(id)`, what a book's record says about its harvest and whether it is in circulation. |
| `helpers/harvestedFiles.ts` | `testBookBaseUrl(bookInstanceId)`, a `baseUrl` that names an empty folder; `serveTestBook(context, book)`, which answers the browser's requests for that book's harvested files from a book in `testBooks/`; `kTestBookShow`, the `show` field of such a book. |
| `helpers/readView.ts` | A book's READ view, in bloom-player: `openReadView(page, bookId)`, which presses READ on the book's page; `openReadViewByAddress(page, bookId, contextLang?)`, which skips the book's page; `waitForPlayerToStart(page, bookId)`; `getPlayerFolder(page)`, which of the site's copies of bloom-player it opened; `getShownPageId(page)`, the page that the player shows; `turnToFirstWidgetPage(page)`, which turns pages until one holds a widget and returns the widget's address; `getShownWidgetLoadStatus(page)`, the HTTP status of the widget's index.html; `countShownWidgetElements(page)`; `clickShownWidget(page)`, which clicks the middle of the widget, and `countPressesThatReachedShownWidget(page)`, the presses that the widget's own window saw since; `turnToFirstQuizPage(page)`, which turns pages until one holds a comprehension quiz; `turnToNextPage(page)`, which swipes the page on a touch screen (a test with `hasTouch`), where the player shows no arrows, and waits until the next page stops sliding; `getShownPageNumber(page)`; `isNarrationPlaying(page)` and `getNarrationPositions(page)`, which read a talking book's audio elements (they hear nothing); `getPlayPauseButtonAction(page)` and `pressPlayPause(page)`; `getShownPageScrollbar(page)`, where the scrollbar of a page's long text shows; `getShownPageTextScroll(page)`; `getPageSlidePosition(page)`, where the row of pages stands; `dragShownPageScrollbar(page, distance)`, which drags that scrollbar with a wandering hand and returns where the row of pages stood meanwhile; `getShownQuizAnswers(page)`, each answer of the quiz shown, whether it is the correct one, chosen and ticked; `chooseShownQuizAnswer(page, index, hand, direction)`, which chooses an answer with the mouse or a finger that moves a little sideways, and `slideFingerOnShownQuizAnswer(page, index, direction, distance)`, a slide too long for a tap, each returning where the row of pages stood for a second after; `recordPlayerSounds(page)`, before `openReadView`, and `takePlayerSounds(page)`, the sounds that the player started since (it hears nothing); `getShownPageText(page)`, the text that the reader sees on the page shown; `isPlayerBackButtonOffered(page)` and `pressPlayerBackButton(page, bookId)`, the player's own back button; `goBackFromReadView(page, bookId)`, the browser's Back; `isFullScreen(page)` and `isPlayerFullScreenButtonShown(page)`. |
| `helpers/statsPage.ts` | A collection's statistics page: `openStatsPage(page, urlKey, screen?)`; `startOpeningStatsPage`, which does not wait for statistics; `chooseStatsScreen(page, label)`; `getChosenStatsScreen(page)`; `expectStatsScreenToShow(page, text)`; `goBackInStatsPage(page)`; `chooseReaderSessionsGrouping(page, choice)`; `chooseStatsStartDay(page, day)`; `isDateRangePickerOpen(page)`; `getStatsScreenBackground(page)`; `waitForStatsShown(page)`; `watchStatsRequests(page)`, which keeps the filter of each request that the page sends to each reading statistics endpoint; `holdStatsAnswers(page)`, which holds back the statistics until released; `waitForBookCountQuery(page)`. |
| `helpers/googleTranslate.ts` | Translating the site as a person does with Google Translate: `translateWithGoogle(page, languageCode)`, which loads Google's own translator (`element.js`) into the page and has it translate, and skips the test when Google does not (its test needs `test.use({ bypassCSP: true })`); `imitateGoogleTranslate(page, languageCode, dictionary)`, which replaces the page's text nodes as Google does, with no server; `countTranslatedText(within)`. |
| `helpers/grid.ts` | `withGridQuery(page, action)`, which returns the page of books that the grid's next query brought; `giveNextGridPageTags(page, tags)`, which gives the first books of that page those tags; `getColumnValues(page, heading)`, each row's book id and its cell in that column; `chooseColumnFilter(page, heading, choice)`; `getMatchingBooksCount(page)`; `expectColumnShown(page, heading)`. |
| `helpers/staffControls.ts` | A book's page as a moderator sees it, with its Staff Controls: `openStaffControls(page, bookId)`; `isStaffControlsShown(page)`; `getStaffFields(page)`, everything that the panel shows of the book; `typeInStaffField(page, label, text)`, `chooseStaffLevel(page, level)`, `markStaffRebrand(page, rebrand)`, `hideBookFromEveryone(page, hide)`, `addStaffChoice(page, chooser, typed, option?)` and `removeStaffChoice(page, chooser, label)` for the Languages, Tags and Features choosers, and `requestHarvesting(page)`; `isStaffSaveEnabled(page)`, `isRequestHarvestingEnabled(page)`; `saveStaffChanges(page)`, the fields that Save sent once the server accepted them; `leaveBookPageByHomeLink(page, answer)` and `reloadBookPageStayingIfAsked(page)`, which answer the box that asks a moderator to stay, and `kStaffUnsavedChangesMessage`, the site's own box's words. |

## The tests

| File | Manual test case |
| --- | --- |
| `downloadForEditingPermissions.e2e.ts` | 108, Download for Editing Permissions |
| `libraryWidgets.e2e.ts` | 539, Library Widgets Still Function: a couple of dev's widget books, found by search, in READ |
| `titleLineBreaks.e2e.ts` | 217, Enter & Shift-Enter in Title → Spaces on blorg |
| `gridLevel.e2e.ts` | 732, Level Column and Filter on the Grid |
| `myBooksPermission.e2e.ts` | 107, My Books Permission Notice |
| `missingFontNotice.e2e.ts` | 140, Unknown Font Harvest Fails |
| `readViewLinks.e2e.ts` | 832, Navigation Buttons and Hyperlinks: its Bloom Library sections (Harvester, Reharvest an Older Book) |
| `googleTranslate.e2e.ts` | 694, BL-15339 - Google Translate on blorg: the site browsed while an imitation of Google Translate replaces its text nodes, and again while Google's own translator translates it (skipped when Google does not translate); Chrome's own Translate menu stays for a person |
| `staffControlsTags.e2e.ts` | 695, BL-15324 - Staff Controls tag save |
| `readScrollWithoutSlide.e2e.ts` | 721, Pages Don't Slide While Scrolling: dev's "1 - Beginning with God Landscape" in READ, opened by its id since dev's copy is out of circulation |
| `readQuizAnswers.e2e.ts` | 747, Comprehension Buttons Navigate Page: a quiz served from `testBooks/quiz` in READ, answered with the mouse and a finger on an emulated touch screen; Bloom Reader and real phones and tablets stay for a person |
| `byLanguageGroups.e2e.ts` | none: a collection's by-language rows and by-language cards, on the fake library (BL-17487) |
| `statsRequests.e2e.ts` | none: how often a collection's statistics page asks for reading statistics, and that it is not rebuilt when its address changes, on the fake library (BL-17534) |
| `searchPage.e2e.ts` | none: which books a search shows, with and without facets, what a search with no match says, when Search Deeper is offered, the searches that open a language's or a feature's page, cancelling a search and a search page's breadcrumbs, on the fake library |
| `bookOwnerControls.e2e.ts` | none: what the owner of a book, a collection editor whom the Bloom API allows and a moderator can do on the book's page on dev (the permission notice, Draft, which formats to show, Delete, Download into Bloom for editing), and that each change holds when the page is loaded again |
| `searchOnDev.e2e.ts` | none: every book that dev's server finds for a plain search and for each facet matches it by its own record, and Search Deeper finds books by more than their titles |
| `bookPageButtons.e2e.ts` | none: which of READ, Translate (or Get this Template), the phone's READ OFFLINE and Get Bloom Reader, and the PDF, ePUB and BloomPUB downloads a book's page offers for the book's record and the device, what each asks for when pressed, and which a limit to one country refuses, on the fake library |
| `bookPageDownloadsOnDev.e2e.ts` | none: the PDF, ePUB and BloomPUB of a book on dev download as real files named after the book |
| `languageTopicLevelFeaturePages.e2e.ts` | none: a language's page (its name and its books, each under its title in that language), a topic's page, a collection's part for a topic, for Other and for a level, filters chained in the address, the Topics collection's cards, and the pages of books with a feature (Sign Language, Activity, Motion), on the fake library |
| `languageAndFilterPagesOnDev.e2e.ts` | none: every book that a language's page on dev lists is in that language, and every book that a language's page narrowed by a level and a topic lists has all three |
| `staffControls.e2e.ts` | none: what a moderator can do under Staff Controls on a book's page on dev (that only a moderator sees them, saving each field, hiding a book from everyone, asking for a new harvest, and the boxes that ask before leaving with changes not saved), and that each saved change holds when the page is loaded again |
| `signInAndOut.e2e.ts` | none: signing in with an email and password and staying signed in after a reload, logging out, and which account the site recognises as a moderator, on dev |
| `myBooks.e2e.ts` | none: My Books lists the user's own books, a draft included, and nobody else's, on dev |
| `reportBook.e2e.ts` | none: Report asks a visitor to sign in, and sends a signed-in user's concern (caught in the browser, so no email goes out), on dev |
| `loginForEditor.e2e.ts` | none: signing in from Bloom tells Bloom who signed in, says when Bloom did not take it, and Bloom's log out signs the person out, with the test in Bloom's place, on dev |
| `homePage.e2e.ts` | none: the home page's banner and child collections in Contentful's order; the language chooser's cards (order, counts, languages merged by code) and how typing narrows them; the header's tabs and logo, which tab is chosen and the Resources section's color (old `/create/` addresses included); and the page that an unknown address shows, on the fake library |
| `appHostedLibrary.e2e.ts` | none: the library as Bloom Reader shows it: the list of languages, its favorites (the languages that the reader downloaded from) and its search, a language's page, which lists only books with a BloomPUB, and a book's page, with its Download and its link to Bloom Library, on the fake library |
| `bookCards.e2e.ts` | none: what a book card shows (its thumbnail, its title in the page's language and cut short when too long, its languages with their feature icons) and that clicking it opens the book's page under the collection's address and breadcrumbs, on the fake library |
| `bookPageShows.e2e.ts` | none: what a book's page shows of the book (its title in the context language, edition, summary, thumbnail and languages, the books that may be its translations, its metadata and related books, its features and reading statistics), the notices while it waits for the harvester or after the harvest failed, the DRAFT stamp, and the message for a book that does not exist, on the fake library |
| `embedding.e2e.ts` | none: which collections a frame of another site shows, by the settings for the site's domain and by a collection's own settings, and the sentence with which it refuses the others; that an embedded book's page shows no breadcrumbs, and that a collection's statistics and report pages refuse a frame, on the fake library |
| `siteLanguage.e2e.ts` | none: the site's own text and the collections' names in the browser's language where the translation files have them, and in English otherwise, on the fake library |
| `readBook.e2e.ts` | none: which language READ shows a book in (a language's page's, the book's first language when it lacks that one), leaving READ by the browser's Back and by the player's back button, and that READ goes full screen on a phone but not on a computer, on the fake library |
| `collectionPageDetails.e2e.ts` | none: a collection's banner from Contentful (title, description, background picture and its credits, logo), the order of its books in an all-books collection and a by-topic row, a collection whose filter is only on its child collections, its download buttons (BloomPUB bundle, Bloom source bundle, Alpha Tiles app), and that a collection opened while scrolled down shows from its top, on the fake library |
| `contentPagesAndOldAddresses.e2e.ts` | none: what a page of the site's own content from Contentful shows (its heading, unless hidden, its Markdown or rich text, the browser tab's title), the addresses that find it, a link in it to another page of the site, and the old and short addresses that lead to the pages that replaced them, on the fake library |
| `fakeLibraryWrites.e2e.ts` | none: the fake library's guard on writes, which keeps the tests that change books away from every real database |
| `bulkEdit.e2e.ts` | none: the Bulk Edit page, on the fake library with a made-up moderator: what each operation saves in the books that the filter finds and in no other book, and who may use it |
