# What Bloom Library does, and which tests check it

This is the list of Bloom Library's behaviors in the scope of the end-to-end tests: browsing (the
home page, collections, search, languages, book pages, reading a book), book settings (what an
owner, a collection editor or a moderator can view and change about a book, and the sign-in that
this takes) and downloads. It says which test checks each behavior today, so that "complete" has a
meaning: every row that is worth a test has one.

A pull request that adds or changes a test updates the rows that the test checks. Each area below
is small enough for one worker to test in one pull request.

## How to read a row

- **Behavior**: what a user sees or can do, in one sentence. A row marked "(?)" is one where a
  test may not be worth having; "Rows where a test may not be worth it", below, says why.
- **State**: `tested` (a test checks the whole behavior), `partly` (a test checks part of it, or
  checks it only in one case or one layout), or `none`.
- **Test now**: the end-to-end test (`e2e/<file>`: what it asserts), and any unit test that
  already covers the behavior well enough. A unit test is named with its path from `src/`.
- **Cost**: what a mistake there would cost users: `high` (people cannot find, read or get books,
  or a person's change or a book is lost), `medium` (a page is wrong or confusing, with a way
  around it), `low` (cosmetic, or seen by few people).
- **Backend**: whether the behavior depends on what a server works out, and which planned move
  touches it:
  - `books`: which books a query finds, their order or counts, a book's record, saving it. The
    move of the book data from Parse to Supabase touches it (draft pull request 621, branch
    `SupabaseMigration`).
  - `functions`: an answer of api.bloomlibrary.org (permissions, deleting a book, reading
    statistics). The move of the functions from Azure to Supabase touches it (BL-16557; draft
    pull requests 19, 20 and 21 of BloomBooks/bloom-core-supabase).
  - `sign-in`: Firebase, then Parse's login and roles. Pull request 621 keeps these on Parse
    ("mixed mode") until the backend's auth milestone, which will touch them.
  - `page`: only what the page does with data that it has (from Contentful, the URL, the
    browser or the book's files). Neither move touches it, though a test may still need books to
    show.
- **Sources**: the files behind the behavior, under `src/`.

## Home page, header and footer

| Behavior | State | Test now | Cost | Backend | Sources |
| --- | --- | --- | --- | --- | --- |
| The home page shows the "Read" collection from Contentful: its banner and its rows of child collections and books. | tested | `homePage.e2e.ts` (fake library): the banner's title and description, then the child collections in Contentful's order (the language chooser, a row of a bookshelf's books, a row of collection cards with their counts), and not a book that is on none of them | high | books | `components/CollectionPage.tsx`, `model/Collections.tsx` |
| The language chooser on the home page shows a card for each language with books, ordered by how many books it has, with the book count on each card. | tested | `homePage.e2e.ts` (fake library): each card's names, count and link, most books first and equal counts by name, "N Languages", and no card for a language whose count in the language table is 0 | high | books | `components/LanguageGroup.tsx`, `components/LanguageCard.tsx`, `connection/LibraryQueryHooks.ts` (`useGetCleanedAndOrderedLanguageList`) |
| Typing in "Find Books By Language" narrows the cards to languages whose name, English name or code matches, and says so when none does. | tested | `homePage.e2e.ts` (fake library): a language's own name, its English name and its code each leave its card alone, a word that matches none shows the message and no card, and emptying the box shows every card again | medium | page | `components/LanguageGroup.tsx` |
| A language whose code has several records with different names shows one card (the records are merged). | tested | `homePage.e2e.ts` (fake library): three records of one code make one card, with the name of the record that has the most books and the books of all three | medium | books | `model/Language.ts` (`getCleanedAndOrderedLanguageList`) |
| The header's tabs (Read, Resources, About) and logo go to their pages, and the tab of the current page is shown as chosen. | tested | `homePage.e2e.ts` (fake library): Read on the home page, then Resources, About and Read each open their page (`/resources`, `/page/resources/about`, `/read`) and are chosen there, and the logo goes home with Read chosen | medium | page | `components/header/Header.tsx`, `components/pages/ThemeForLocation.tsx` |
| The footer's links (Support, Downloads, Grids, Terms of Use, Privacy Policy, Donate) go to their pages. (?) | none | | low | page | `components/Footer.tsx` |
| A collection page under Resources ("create") gets the Resources theme and tab. | tested | `homePage.e2e.ts` (fake library): a collection opened by its old address under `/create/` goes to `/resources/...` with the Resources tab chosen and the header in the Resources color, while the same collection outside Resources (its name starts with "resources") keeps Read's tab and color | low | page | `components/pages/ThemeForLocation.tsx` |
| An address that matches no collection or page shows "page not found". | tested | `homePage.e2e.ts` (fake library): an unknown collection, an unknown collection under a known one, and an unknown `/page/...`, but not the home page | medium | page | `components/PageNotFound.tsx`, `components/CollectionPage.tsx` |

## Search

| Behavior | State | Test now | Cost | Backend | Sources |
| --- | --- | --- | --- | --- | --- |
| Typing words in the search box and pressing Enter shows "Books matching …" with the books whose titles contain the words, in that order. | tested | `searchPage.e2e.ts`: the books whose titles hold the words, in that order, in any case, and not a title with the same words in another order (fake library); `searchOnDev.e2e.ts`: every book that dev's server finds for two words of a title holds them in its title (dev) | high | books | `components/SearchBox.tsx`, `model/Collections.tsx` (`makeVirtualCollectionForSearch`) |
| A search with no match says that nothing matched. | tested | `searchPage.e2e.ts`: the message that names the words, no books, and a count of 0 (fake library) | medium | books | `components/NoSearchResults.tsx`, `components/CollectionSubsetPage.tsx` |
| "Search Deeper" searches the words in every field that the search indexes, not only titles, and is offered only after a plain search. | partly | `searchOnDev.e2e.ts`: after a plain search for a topic's word, Search Deeper opens the loose search, finds books whose titles lack the word, and is no longer offered (dev); `searchPage.e2e.ts`: offered after a plain search with and without books (fake library). After a search with facets it is offered too, which is BL-17626; its test is `test.fixme` until that is fixed | medium | books | `components/SearchDeeper.tsx`, `connection/LibraryQueryHooks.ts` |
| A search with facets (`topic:`, `level:`, `feature:`, `language:`, `uploader:`, `publisher:`, `originalPublisher:`, `copyright:`, `license:`, `country:`, `branding:`, `title:`, quoted values) finds the books that match each facet. | partly | `searchPage.e2e.ts`: each facet but `uploader:` shows exactly the books that match it, and two facets together show the books that match both (fake library); `searchOnDev.e2e.ts`: every book that dev's server finds for each facet, `uploader:` included, matches it by its own record (dev). Not working, so `test.fixme` until fixed: `topic:` alone (BL-17624; it works beside another facet) and quoted values (BL-17625); unit: `connection/SplitString.test.ts`, `connection/LibraryQueryHooksFast.test.ts` and `connection/LibraryQueryHooks.test.ts` check the query that a facet builds | high | books | `connection/LibraryQueryHooks.ts` (`splitString`, `constructParseBookQuery`) |
| Searching a language's name (or "Chinese") opens that language's page instead of a list of books. | tested | `searchPage.e2e.ts`: a language's English name and its own name, in any case, and "chinese", open the language's page, which lists its books (fake library); unit: `model/SpecialSearch.test.ts` | medium | books | `model/SpecialSearch.ts` |
| Searching a feature's name, or a special word such as "covid", opens its collection. | tested | `searchPage.e2e.ts`: "Talking Book" opens `/talking-books` and "covid" opens `/covid19` (fake library); unit: `model/SpecialSearch.test.ts` | low | page | `model/SpecialSearch.ts` |
| Clearing the search box and pressing Enter cancels the search. | tested | `searchPage.e2e.ts`: goes back to the home page, or to the collection that an address searched in (fake library) | low | page | `components/SearchBox.tsx` |
| The breadcrumbs of a search page show the collection that it searched in and the search, and each goes back to its page. | tested | `searchPage.e2e.ts`: Home, the collection and the search (a plain search's and a facet search's label); Home and the collection lead to their pages, and the search page lists only that collection's matching books (fake library) | low | page | `components/Breadcrumbs.tsx` |

## Collection pages

| Behavior | State | Test now | Cost | Backend | Sources |
| --- | --- | --- | --- | --- | --- |
| A collection's page shows its banner from Contentful: title, description, picture and the picture's credits. | tested | `collectionPageDetails.e2e.ts` (fake library): the banner's title, its description from markdown, its background picture, its logo with the logo's alternative text, and the background picture's credits from the "Image Credits" button; a banner without pictures shows no background, no logo and no credits button, and neither does one whose picture has no credits; a collection that names no banner shows its own name; `homePage.e2e.ts` checks the home page's banner | medium | page | `components/banners/*`, `components/CollectionPage.tsx` |
| The banner says how many books the collection has, counting each book once and leaving out drafts, books out of circulation and rebranded duplicates. | tested | `collectionLayouts.e2e.ts` (fake library): a by-topic collection counts a book in two rows once and leaves out drafts and books out of circulation, a no-books collection still counts its books, and the page that a More card opens counts the row's books; rebranded duplicates are left out only when the collection's filter says `rebrand: "No"` (otherwise they are counted and listed), and both cases are tested; `byLanguageGroups.e2e.ts` checks "N books in M languages"; on dev, `collectionPageOnDev.e2e.ts` checks the count of a topic's page of all its books | high | books | `components/BookCount.tsx`, `connection/LibraryQueryHooks.ts` (`useGetBookCount`) |
| A collection lists only its books (its filter), and never drafts or books out of circulation. | tested | `collectionLayouts.e2e.ts` and `byLanguageGroups.e2e.ts` leave out a book that is not on the collection's bookshelf, and drafts and books out of circulation (fake library); on dev, `collectionPageOnDev.e2e.ts` lists a topic's books without the draft and the book out of circulation that it made | high | books | `connection/LibraryQueryHooks.ts` (`constructParseBookQuery`) |
| A collection with the default (by-topic) layout shows a row of books for each topic. | tested | `collectionLayouts.e2e.ts` (fake library): rows in the site's order of topics, a book with two topics in both, "Other" last, and a collection with no layout in Contentful laid out by topic | high | books | `components/ByTopicsGroups.tsx`, `components/CollectionLayout.tsx` |
| A by-level collection shows a row of books for each level, set or computed. | tested | `collectionLayouts.e2e.ts` (fake library): Level 1 to 4 and "Books that don't have a level", with a level that a person set winning over the computed one | medium | books | `components/ByLevelGroups.tsx` |
| A by-language collection shows a row for each language, sorted by the language's name, with picture books last. | tested | `byLanguageGroups.e2e.ts` (fake library) | high | books | `components/ByLanguageGroups.tsx` |
| A by-language row shows a book only once when the library has near-duplicates of it, and a feature's collection shows a book only in the rows of the languages that have the feature, or, when it has the feature in none of them, in the row of its PDF language or else its first language. | tested | `byLanguageGroups.e2e.ts` (fake library) | medium | books | `components/ByLanguageGroups.tsx`, `model/DuplicateBookFilter.ts` |
| A by-language-cards collection shows a card for each language with its number of books, and a card opens that language's books (by topic or by level, as the layout says). | tested | `byLanguageGroups.e2e.ts` (fake library); unit: `components/ByLanguageCards.test.ts` (filters) | high | books | `components/ByLanguageCards.tsx` |
| An all-books collection shows all its books in one group, and a no-books collection shows none. | tested | `collectionLayouts.e2e.ts` (fake library): 21 books in one group with no More card; a no-books collection lists none | medium | books | `components/CollectionLayout.tsx`, `components/BookCardGroup.tsx` |
| A collection's books are in the order that it sets: newest first, by title with numbers by value, or by title after a leading number. | tested | `collectionPageDetails.e2e.ts` (fake library): an all-books collection and a by-topic row each show newest first when the collection sets no order or sets newest first, last uploaded first, by title with numbers by their value, and by title after a leading number; `byLanguageGroups.e2e.ts` checks the orders in by-language rows, by each row's language; unit: `connection/sorting.test.ts` | medium | books | `connection/sorting.ts`, `connection/LibraryQueryHooks.ts` |
| A collection's child collections show as a row of cards, in Contentful's order, and a card opens its collection under the parent's breadcrumbs. | tested | `collectionLayouts.e2e.ts` (fake library): cards in Contentful's order with their book counts, and a card opens its collection under the parent's breadcrumbs | high | page | `components/CollectionPage.tsx`, `components/CardGroup.tsx`, `components/CollectionCard.tsx`, `components/Routes.tsx` (`getUrlForTarget`) |
| A row of books that has more than it shows ends with a "More" card, which opens all the row's books. | tested | `collectionLayouts.e2e.ts` (fake library): a topic row of 21 books shows 20 and a More card, which opens a page of all 21 (its last breadcrumb reads "topic:Math": BL-17630, whose test is `test.fixme` until it is fixed) | high | books | `components/BookGroup.tsx`, `components/MoreCard.tsx`, `components/CollectionSubsetPage.tsx` |
| A collection whose filter is on its child collections only lists the books of its children, and one with no filter anywhere lists none. | tested | `collectionPageDetails.e2e.ts` (fake library): a collection with no filter of its own counts in its banner the books of its children and of their children, a book on two of them once, and shows only a row of its child's books and a card for its grandchild, with no other book of the library; when no child has a filter either, it shows no count and no books; unit: `connection/LibraryQueryHooksFast.test.ts` (`getFilterForCollectionAndChildren`), `components/ByLanguageCards.test.ts` | medium | books | `model/Collections.tsx` (`getFilterForCollectionAndChildren`) |
| A collection with a BloomPUB bundle, a Bloom source bundle or an Alpha Tiles app offers a button that downloads it. | tested | `collectionPageDetails.e2e.ts` (fake library): each button's words and address, and that pressing it asks the browser for that address; the Alpha Tiles link gets `external=true` (so that Bloom Reader hands it to the phone) unless it already has it; a collection with none of them offers no button | medium | page | `components/banners/DownloadBundleButton.tsx`, `components/AlphaTilesButton.tsx` |
| A collection with a sponsor's image shows it under the books. (?) | none | | low | page | `components/CollectionPage.tsx` |
| Opening a collection while scrolled down on another page shows the new page from its top. | tested | `collectionPageDetails.e2e.ts` (fake library): a collection's card pressed 300 pixels down a tall page opens a tall collection at its top. The test passes even without `ScrollToTop`, because the page drops to one screen's height while the route changes (a collection that is already loaded included) and the browser then scrolls to the top itself; it fails only if both stop happening | low | page | `ScrollToTop.tsx` |

## Language, topic, level and feature pages

| Behavior | State | Test now | Cost | Backend | Sources |
| --- | --- | --- | --- | --- | --- |
| A language's page (`/language:<code>`) is named for the language (Contentful's own collection for it, or the template's "$1") and lists the books in that language. | tested | `languageTopicLevelFeaturePages.e2e.ts` (fake library): "French (français) books" from the template's "$1", a language's own collection's label with "books" after it, and only the language's books, in rows by topic as the template lays them out; on dev, `languageAndFilterPagesOnDev.e2e.ts`: every book that a language's page lists is in that language by its record; `googleTranslate.e2e.ts` opens one and checks its heading | high | books | `model/Collections.tsx` (`makeLanguageCollection`) |
| A book in a language's page shows its title in that language. | tested | `languageTopicLevelFeaturePages.e2e.ts` (fake library): a book in English and French shows its French title on French's page; `byLanguageGroups.e2e.ts` (fake library) in by-language rows | high | page | `model/Book.ts` (`getBestTitle`), `components/Routes.tsx` (`getContextLangTagFromLanguageSegment`) |
| A topic's page (`/topic:<name>`) lists the books with that topic in a row for each language (the layout of Contentful's topic template); a collection's part for a topic (`<urlKey>/:topic:<name>`) lists the collection's books with that topic grouped by level, and its part for "Other" the books with no topic. | tested | `languageTopicLevelFeaturePages.e2e.ts` (fake library): `/topic:Math` lists only Math books, by language; `/<urlKey>/:topic:Math` lists them in Level 1 and Level 2 rows (a computed level too) with its count, and `:topic:Other` the book with no topic; on dev, `collectionPageOnDev.e2e.ts` lists a topic's made book | medium | books | `model/Collections.tsx` (`makeTopicCollection`), `components/CollectionSubsetPage.tsx` |
| Filters chain in the address (`:level:1/:topic:Math`): each narrows the list, and after both a topic and a level the page lists the books without further rows. | tested | `languageTopicLevelFeaturePages.e2e.ts` (fake library): `:level:1` gives a row for each topic of the level's books, and `:level:1/:topic:Math` and `:topic:Math/:level:1` both list all 21 of their books in one group with no More card, with their count; on dev, `languageAndFilterPagesOnDev.e2e.ts`: every book that `/language:<code>/:level:<n>/:topic:<name>` lists has all three by its record, and the book that they came from is among them | medium | books | `components/CollectionSubsetPage.tsx`, `components/Routes.tsx` (`splitPathname`) |
| A feature's page (talking books, sign language, activities, …) lists the books with that feature, in the rows of the languages that have it. | tested | `languageTopicLevelFeaturePages.e2e.ts` (fake library), with Contentful's own layouts and filters: Sign Language's language cards count a book only in the language that it signs in, Activity's ("activity OR quiz") count books with either, a card opens its books, and Motion's rows list a feature of the whole book in each of its languages; `byLanguageGroups.e2e.ts` checks talking books in by-language rows | medium | books | `components/FeatureHelper.tsx`, `connection/LibraryQueryHooks.ts` |
| The Topics collection shows a card for each topic. | tested | `languageTopicLevelFeaturePages.e2e.ts` (fake library): a card for every topic in alphabetical order with its number of books, and the Math card opens Math's page | medium | books | `model/Collections.tsx` |

## Book cards

| Behavior | State | Test now | Cost | Backend | Sources |
| --- | --- | --- | --- | --- | --- |
| A book card shows the book's thumbnail and its title in the page's language, cut short with "..." when it is too long. | tested | `bookCards.e2e.ts` (fake library): the harvester's thumbnail from the book's own folder, loaded; the title in the language of a language's page and the book's own title elsewhere; a long title cut to a start of itself and "..."; `byLanguageGroups.e2e.ts` reads card titles | medium | page | `components/BookCard.tsx`, `components/SmartTruncateMarkup.tsx` |
| A book card shows the book's languages and an icon for each of its features. | tested | `bookCards.e2e.ts` (fake library): the book's first language (its PDF's) first, or the page's language first on a language's page, each followed by an icon for each feature that the book has in that language and none for a feature of no language; unit: `components/BookCard.test.ts` (`getLanguageFeatures`) | low | page | `components/BookCard.tsx`, `components/LanguageFeatureList.tsx` |
| Clicking a book card opens the book's page, under the collection's breadcrumbs. | tested | `bookCards.e2e.ts` (fake library): from a bookshelf's page and from a language's page, the book's page opens under that collection's address and breadcrumbs, with the title in that page's language; `googleTranslate.e2e.ts` opens a book from a language's page | high | page | `components/BookCard.tsx`, `components/Breadcrumbs.tsx` |

## A book's page: what it shows

| Behavior | State | Test now | Cost | Backend | Sources |
| --- | --- | --- | --- | --- | --- |
| A book's page shows its title (line breaks as spaces), credits, summary, thumbnail and edition. | tested | `bookPageShows.e2e.ts` (fake library): the page shows the book's title, its edition under it, its summary and the thumbnail from the book's folder; `titleLineBreaks.e2e.ts` (line breaks). The page shows no credits: `BookDetailHeaderGroup.tsx` has them commented out (BL-7990), so there is nothing to test | high | books | `components/BookDetail/BookDetailHeaderGroup.tsx`, `model/Book.ts` |
| The title is the one in the context language (`?lang=` or the language page that opened it), else the book's first language. | tested | `bookPageShows.e2e.ts` (fake library): with `?lang=` the title is the book's title in that language, and with a language that the book has no title in, or no `?lang=`, the record's own `title` (`getBestTitle` falls back to that field, not to the first language's title); `bookCards.e2e.ts` checks the title in the language of the language page that opened the book | medium | page | `model/Book.ts` (`getBestTitle`), `components/BookDetail/BookDetail.tsx` |
| The page lists the book's languages, each a link to that language's page, or says "Picture Book (no text)". | tested | `bookPageShows.e2e.ts` (fake library): each of the book's languages is a link to `/language:<code>`, named as the site names it ("French (français)"), and a book with no language says "Picture Book (no text)" | medium | books | `components/BookDetail/BookDetailHeaderGroup.tsx`, `components/LanguageLink.tsx` |
| "N books that may be translations" links to the books with the same first picture. | tested | `bookPageShows.e2e.ts` (fake library): the page counts the other books with the same `bookHashFromImages` ("2 books that may be translations"), shows no link for a book whose images no other book shares, and the link opens `/bookHash:<hash>`, which lists the book and the others (one of the books with those images in each language) | low | books | `components/BookDetail/BookDetailHeaderGroup.tsx`, `connection/LibraryQueryHooks.ts` (`useGetPhashMatchingRelatedBooks`) |
| The metadata shows level, page count, copyright, license (a link, or "Ask the copyright holder"), upload and update dates, the uploader's email hidden in part, tags, keywords as search links and the source of an imported book. | tested | `bookPageShows.e2e.ts` (fake library): level, pages, copyright, a Creative Commons license as a link to its page, "Ask the copyright holder" for `ask`, "Uploaded <date> by <name>@..." for a book never updated and "First uploaded … by …" with "Updated on …" for one that was, only the topic and region tags, keywords as links to `/:search:<keyword>`, and "Imported from <host>" with a link to the source. A `custom` license (a button that shows the license notes) is not tested | medium | books | `components/BookDetail/MetadataGroup.tsx`, `components/BookDetail/LicenseLink.tsx`, `components/BookDetail/KeywordLinks.tsx` |
| Related books that the book's record names are listed as links. | tested | `bookPageShows.e2e.ts` (fake library): the related books that the book's `relatedBooks` record names are listed as links to their pages, leaving out the book itself and one out of circulation; a book with none lists none | low | books | `components/BookDetail/MetadataGroup.tsx` (`useGetRelatedBooks`) |
| The features of the book are listed. | tested | `bookPageShows.e2e.ts` (fake library): the icons of the features that the book has are marked (blue), the others are there greyed, and each leads to its collection (Talking Book to `/talking-books`) | low | page | `components/BookDetail/FeaturesGroup.tsx` |
| A rebranded book says that it is a duplicate with a new branding. (?) | none | | low | page | `components/BookDetail/MetadataGroup.tsx` |
| The page shows how many reads, devices and downloads for translation the book has. | tested | `bookPageShows.e2e.ts` (fake library): the reading statistics' reads, devices and downloads for translation for the book, leaving out those that are zero, and nothing for a book that the statistics do not know | low | functions | `components/BookDetail/BookStats.tsx` |
| While the harvester has not finished, the page says that the book is being processed, or that it is taking too long. | tested | `bookPageShows.e2e.ts` (fake library): a book that is New or InProgress and uploaded within the hour says that it will be processed soon; one uploaded hours ago says that the server is having problems, with the hours since upload; a harvested book shows no notice | medium | page | `components/BookDetail/HarvestProgressNotice.tsx` |
| A book whose harvest failed says so; one with missing fonts names each as a link to a form filled in with the font and the book; one with invalid fonts names them. | tested | `missingFontNotice.e2e.ts` (on dev) checks missing fonts and the form's link; `bookPageShows.e2e.ts` (fake library): a failed harvest says that the server had a problem, and invalid fonts are named in the notice that takes its place | medium | page | `components/BookDetail/HarvesterProblemNotice.tsx`, `components/BookDetail/MissingFontNotice.tsx`, `components/BookDetail/InvalidFontNotice.tsx` |
| A draft book shows a DRAFT stamp. | tested | `bookPageShows.e2e.ts` (fake library): a draft shows the DRAFT stamp, and a book that is not a draft does not | low | page | `components/BookDetail/BookDetail.tsx` |
| A book that does not exist shows a message instead of a page. | tested | `bookPageShows.e2e.ts` (fake library): an id that no book has shows "Sorry, we could not find that book." in place of a book's page; `bookOwnerControls.e2e.ts` checks it after Delete | medium | books | `components/BookDetail/BookDetail.tsx` |
| The browser tab's title is "Bloom Library: <the book's title>". (?) | none | | low | page | `components/Routes.tsx` (`useSetBrowserTabTitle`) |

## A book's page: reading, downloads and other buttons

| Behavior | State | Test now | Cost | Backend | Sources |
| --- | --- | --- | --- | --- | --- |
| READ is offered when the harvester made the book's web version and nobody hid it, and opens the book in the player. | tested | `bookPageButtons.e2e.ts`: a harvested book offers READ, which opens it in the player; READ is absent when the harvester decided against the web version or made none, when the uploader or a moderator hid it, and when the harvest failed or waits again (fake library); `libraryWidgets.e2e.ts`, `readViewLinks.e2e.ts` and others press READ on dev's books | high | page | `components/BookDetail/BookDetailHeaderGroup.tsx`, `components/BookDetail/ReadButton.tsx` |
| The PDF, ePUB and BloomPUB buttons download the book's files, under the book's name (spaces, not "+"), and a button is disabled with a reason when that file is hidden or was not made. | tested | `bookPageButtons.e2e.ts`: each icon asks for the book's file, the PDF from the upload bucket and the ePUB and BloomPUB from the harvest bucket, with a space where the uploaded name has "+"; each is disabled, its tooltip giving the reason, when the uploader or a moderator hid it, the harvester decided against it, the library lacks it, or the harvest failed or waits again (fake library); `bookPageDownloadsOnDev.e2e.ts`: on dev, each icon downloads a real PDF, ePUB and BloomPUB, named after the book with its spaces; `missingFontNotice.e2e.ts` downloads a PDF and checks that it is one; unit: `components/BookDetail/FsArtifactUrls.test.ts`, `model/FsUrl.test.ts`, `components/ArtifactHelper.test.ts` | high | page | `components/BookDetail/DownloadsGroup.tsx`, `components/BookDetail/ArtifactHelper.ts`, `model/FsUrl.ts` |
| On a phone, the buttons for files that nobody decided to show are hidden. On Android (or in the app), "Download into Bloom Reader" (READ OFFLINE) and "Get Bloom Reader" are offered when the harvest is done and the BloomPUB may be downloaded; an iPhone gets neither. | tested | `bookPageButtons.e2e.ts` (fake library, with a phone's user agent): on Android a harvested book offers READ OFFLINE and Get Bloom Reader, and no BloomPUB icon; a book whose BloomPUB may not be downloaded, or whose harvest is not done, offers neither; a PDF that the uploader hid and an ePUB that was not made have no icon; an iPhone gets neither button and no BloomPUB icon. In the app, the page shows its own Download button in place of these two (`BookDetailHeaderGroup.tsx`), which the row about a book's page in "The library in Bloom Reader" covers | medium | page | `components/BookDetail/DownloadsGroup.tsx`, `components/BookDetail/ReadOfflineButton.tsx`, `components/BookDetail/GetBloomReaderButton.tsx` |
| "Translate into your language" shows a dialog that asks for Bloom, then hands the book to Bloom through a `bloom://` link that names the minimum Bloom version; it is not offered on phones, when embedded, or when the shellbook is hidden. | tested | `bookPageButtons.e2e.ts` (fake library): Translate shows "Almost there…", which says that Bloom must be installed, then hands Bloom one `bloom://localhost/order` link with the book's folder, its title and `minVersion=4.8`; it is not offered when the uploader hid the shellbook, in a page that another site embeds in a frame, or on an Android phone or an iPhone | high | page | `components/BookDetail/DownloadToBloomButton.tsx`, `components/BookDetail/DownloadPreflightDialog.tsx`, `components/BookDetail/DownloadingShellbookDialog.tsx` |
| A template book offers "Get this Template" in place of Translate. | tested | `bookPageButtons.e2e.ts` (fake library): a book suitable for making shells offers "Get this Template" and no Translate, and the button hands the book to Bloom | medium | page | `components/BookDetail/GetTemplateButton.tsx` |
| Outside the country that the uploader named, a book refuses each action that its limits cover, naming the country: READ only under a limit on viewing, the PDF, ePUB and BloomPUB buttons under a limit on downloading anything (or viewing), and Translate under any of the three, the shellbook limit included. A download-only limit leaves READ alone. | partly | `bookPageButtons.e2e.ts` (fake library, the visitor's country decided by the test): outside the country, a limit on viewing refuses READ, the PDF and Translate, a limit on downloading anything refuses the PDF and Translate, and a shellbook limit refuses only Translate, each with the alert that names the country; inside it, all three go ahead. The tests answer the site's question for the country's name themselves: the site asks restcountries.eu, which is gone, so on the real site the page does nothing at all outside the country (BL-17632); the test with the real lookup is `fixme` until that is fixed | medium | page | `model/Book.ts` (`checkCountryPermissions`), `components/BookDetail/ReadButton.tsx`, `components/BookDetail/DownloadsGroup.tsx`, `components/BookDetail/DownloadToBloomButton.tsx` |
| Report asks a signed-in user what concerns them about the book and sends it; it asks anyone else to sign in. | tested | `reportBook.e2e.ts`: on dev, Report asks a visitor to sign in and its button signs them in; then it shows the book's title and the user's email for replies, Send waits for a concern, and Send hands the parse server's `sendConcernEmail` the user's email, the concern and the book's id (caught in the browser, so no email goes out) and says "Your concern has been reported."; Cancel sends nothing | medium | sign-in | `components/BookDetail/ReportButton.tsx`, `components/BookDetail/ReportDialog.tsx`, `connection/ParseServerConnection.ts` (`sendConcernEmail`) |
| Share opens a sharing page for the book, with its picture. (?) | none | | low | page | `components/BookDetail/SharingButtons.tsx` |

## Reading a book

| Behavior | State | Test now | Cost | Backend | Sources |
| --- | --- | --- | --- | --- | --- |
| READ (`/player/<id>`) shows the book in bloom-player from its harvested files, in the context language when the book has it. | tested | `readBook.e2e.ts` (fake library): READ from a book's card on a language's page shows a bilingual book's text in that language, READ from a book's page with no language shows its first language, and so does READ in a language that the book lacks; `readScrollWithoutSlide.e2e.ts`, `readQuizAnswers.e2e.ts`, `libraryWidgets.e2e.ts` open books in READ | high | page | `components/ReadBookPage.tsx` |
| Back from READ returns to the book's page. | tested | `readBook.e2e.ts` (fake library): the browser's Back from READ opened by the book's page returns to that page (in the language of its address), where the player offers no back button of its own; READ opened by its address offers the player's back button, which opens the book's page with the same language; `readViewLinks.e2e.ts` checks Back after a link inside the book | high | page | `components/ReadBookPage.tsx` |
| A link in a book to a page, another book (found by its instance id) or a web address works, and Back returns from a jump. | tested | `readViewLinks.e2e.ts` | medium | books | `book-navigation-interceptor-sw.js`, `components/ReadBookPage.tsx` |
| A widget in a book loads and takes a click without turning the page. | tested | `libraryWidgets.e2e.ts` | medium | page | bloom-player, `components/ReadBookPage.tsx` |
| Choosing a quiz answer marks it and plays its sound once, without turning the page. | tested | `readQuizAnswers.e2e.ts` | medium | page | bloom-player |
| Dragging the scrollbar of a page's long text scrolls it without sliding the page, and the narration plays and pauses. | tested | `readScrollWithoutSlide.e2e.ts` | medium | page | bloom-player |
| On a phone, READ goes full screen. | tested | `readBook.e2e.ts` (fake library): on an Android phone's screen, READ goes full screen without the player's Full Screen button, and the browser's Back ends full screen; a computer with a window as small as a phone's stays in the window and gets the Full Screen button. Real phones stay for a person | low | page | `components/ReadBookPage.tsx` |
| Leaving READ reports the pages read to analytics. (?) | none | | low | page | `components/ReadBookPage.tsx`, `analytics/BloomPlayerAnalytics.ts` |

## Signing in and My Books

| Behavior | State | Test now | Cost | Backend | Sources |
| --- | --- | --- | --- | --- | --- |
| "Sign In / Sign Up" in the user menu signs a person in with their email and password, and the menu then shows their avatar. | tested | `signInAndOut.e2e.ts`: on dev, the menu offers only Sign In before; after signing in the header shows the avatar and the menu the user's email, My Books and Log Out, and the user is still signed in after the page is loaded again; unit: `connection/ParseServerConnection.test.ts` (signing in again, two at once) | high | sign-in | `components/User/UserMenu.tsx`, `components/User/LoginDialog.tsx`, `connection/ParseServerConnection.ts`, `authentication/` |
| Log Out signs the person out, and the page then shows what an anonymous person sees. | tested | `signInAndOut.e2e.ts`: on dev, Log Out on the user's own book's page takes away the permission notice, the menu offers only Sign In, and Report asks the person to sign in | medium | sign-in | `components/User/UserMenu.tsx`, `connection/ParseServerConnection.ts` |
| My Books lists the signed-in user's own books, drafts included. | tested | `myBooks.e2e.ts`: on dev, My Books lists the user's book and their draft, not a book of the moderator account's, and every book that it lists has the user as its uploader; `myBooksPermission.e2e.ts` opens one from there | high | books | `model/Collections.tsx` (`my-books`) |
| A moderator is recognised as one (by Parse's roles) and gets the moderators' controls. | tested | `signInAndOut.e2e.ts`: on dev, the moderator account's user menu has "Show Troubleshooting Stuff (staff only)" and the ordinary account's has not; `staffControls.e2e.ts`: only the moderator sees Staff Controls on a book's page; `bulkEdit.e2e.ts` checks a made-up moderator and a made-up user who is not one on the fake library | high | sign-in | `connection/ParseServerConnection.ts`, `connection/LoggedInUser.ts` |
| Signing in from Bloom (`/login-for-editor`) signs in and tells Bloom who signed in. | tested | `loginForEditor.e2e.ts`: on dev, the page asks the person to sign in, sends the Bloom on the port that it names the user's email, session token and id, says that they logged in, and its Close opens My Books; it says that the login failed when Bloom does not take it; with `mode=logout` it signs the person out and asks Bloom to come to the front (the test answers in Bloom's place) | high | sign-in | `components/User/LoginForEditor.tsx`, `editor.ts` |

## Book settings: owners and collection editors

| Behavior | State | Test now | Cost | Backend | Sources |
| --- | --- | --- | --- | --- | --- |
| The uploader of a book, and a user whom the Bloom API allows to change it, see "You have permission to modify this book"; others do not. | tested | `myBooksPermission.e2e.ts` checks the uploader, and another's book; `bookOwnerControls.e2e.ts`: a collection editor whom the API allows to change a book on their bookshelf sees the notice, and does not see it on another's book off their bookshelf | high | functions | `components/BookDetail/BookOwnerControlsBox.tsx`, `connection/LibraryQueryHooks.ts` (`useGetPermissions`) |
| "Download into Bloom for editing" shows to a regular user on their own books, a collection editor on their collection's books and their own, and a moderator on every book. | tested | `downloadForEditingPermissions.e2e.ts` | high | functions | `components/BookDetail/BookOwnerControlsBox.tsx` |
| "Download into Bloom for editing" hands the book to Bloom for editing, and "Try downloading it again" does the same. | tested | `bookOwnerControls.e2e.ts`: the uploader presses it, goes past "Almost there…", and "Here it comes!" shows; each press hands Bloom (without starting it) a bloom://localhost/order link with the book's S3 folder, its title, minVersion 6.0, forEdit and its database id | high | page | `components/BookDetail/DownloadToBloomButton.tsx`, `components/BookDetail/DownloadingShellbookDialog.tsx` |
| The uploader can mark the book a draft, which takes it out of every list but My Books, and back. | tested | `bookOwnerControls.e2e.ts`: on dev, the Draft box is still ticked (and then unticked) when the page is loaded again; the draft leaves a topic's page and stays in My Books, and comes back to the topic's page | high | books | `components/BookDetail/BookOwnerControlsBox.tsx` |
| The uploader can hide or show each of the book's files (PDF, ePUB, BloomPUB, READ, shellbook), and the control shows when the harvester or a moderator already hid one. | tested | `bookOwnerControls.e2e.ts`: on dev, the uploader hides all five, and each still says Hide when the page is loaded again, while the page offers no READ, no Translate button and greyed-out downloads; then shows them all again. A PDF that a moderator hid and an ePUB that the harvester hid show "Automatic (Hide)" with who decided, and the uploader's Show brings the PDF back | high | books | `components/BookDetail/ArtifactVisibilityPanel/*`, `model/ArtifactVisibilitySettings.ts` |
| The uploader, a user whom the API allows, or a moderator can delete the book after confirming, and it is gone from the library. | tested | `bookOwnerControls.e2e.ts`: the uploader, a moderator, and a collection editor on a book on their bookshelf each see Delete; Cancel leaves the book on dev; confirming deletes it through the Bloom API, its page then says it cannot be found, and its topic's page no longer lists it | high | functions | `components/BookDetail/DeleteButton.tsx`, `connection/LibraryQueryHooks.ts` (`deleteBook`) |

## Book settings: moderators (Staff Controls)

| Behavior | State | Test now | Cost | Backend | Sources |
| --- | --- | --- | --- | --- | --- |
| Only a moderator sees Staff Controls on a book's page. | tested | `staffControls.e2e.ts`: a visitor and the book's uploader see no Staff Controls on the book's page, and a moderator does; `staffControlsTags.e2e.ts` uses them | high | sign-in | `components/BookDetail/StaffControlsBox.tsx` |
| Adding or removing a tag enables Save, and Save keeps the new tags. | tested | `staffControlsTags.e2e.ts` | high | books | `components/Admin/StaffPanel.tsx`, `components/Admin/StaffMultiChoosers.tsx` |
| A moderator can change the title, summary, notes, level, keywords, languages, features, publisher and whether the book is a rebrand, and Save keeps them. | tested | `staffControls.e2e.ts`: on dev, a moderator types a new title, summary, notes, keywords and publisher, chooses a level, adds a language and a feature and ticks Is a Rebrand; Save sends them (the level as a `level:` tag, the keywords one by one), and the page loaded again shows every change and nothing else changed | high | books | `components/Admin/StaffPanel.tsx`, `model/Book.ts` (`saveAdminDataToParse`) |
| Leaving the page with changes not saved asks the moderator to save or cancel them. | tested | `staffControls.e2e.ts`: with a change not saved, following a link within the site shows the site's box "Please save your changes or Cancel" (staying keeps the change, OK leaves without saving it), and Reload shows the browser's own box; after Save, nothing asks | medium | page | `components/Admin/StaffPanel.tsx` |
| "Hide this Book from Everyone" takes the book out of circulation, so that no list shows it but My Books, and clearing it brings the book back. | tested | `staffControls.e2e.ts`: on dev, a moderator hides another user's book and it is still hidden when the page is loaded again; it leaves a topic's page, its uploader's My Books still lists it, and clearing the box brings it back to the topic's page | high | books | `components/Admin/HideBookControl.tsx` |
| A moderator can ask for the book to be harvested again. | tested | `staffControls.e2e.ts`: on a book out of circulation, which dev's harvester leaves alone, Request Harvesting shows "Requested", greys itself out and enables Save, and nothing reaches the server until Save; Save sends harvestState "Requested" with the book still out of circulation, the page loaded again shows "Requested", and the record's other harvest fields are as before, so dev's harvester did not take it | medium | books | `components/Admin/StaffPanel.tsx` |
| The raw book data panel shows the book's record as values. (?) | none | | low | books | `components/BookDetail/StaffControlsBox.tsx` |

## The library in Bloom Reader (app-hosted)

| Behavior | State | Test now | Cost | Backend | Sources |
| --- | --- | --- | --- | --- | --- |
| `/app-hosted-v1/langs` lists the languages with books, favorites first, and its search narrows them. | tested | `appHostedLibrary.e2e.ts`: the languages that have books in alphabetical order after the favorites, with a language whose usage count is 0 left out, and a search by English name, own name or code that hides the favorites and says when nothing matches; `scripts/old-chromium-smoke.mjs` (`pnpm test:old-chromium`) walks it in Chrome 64 against production | high | books | `components/appHosted/AppHostedLanguageGroup.tsx` |
| The languages that a reader downloaded books from become their favorites, most recent first, up to three. | tested | `appHostedLibrary.e2e.ts`: English is the favorite of a reader who has downloaded nothing, and each Download moves its language to the front; the page shows two favorites, though Download keeps three languages in its cookie (`AppHostedLanguageGroup.tsx` has room for two) | medium | page | `components/appHosted/AppHostedLanguageGroup.tsx` |
| A language's page in the app lists only books that have a BloomPUB that may be downloaded. | tested | `appHostedLibrary.e2e.ts`: a book whose record has `hasBloomPub` false is left out (the query asks only for `hasBloomPub`; a listed book whose uploader hid its BloomPUB offers no Download on its page, below); `scripts/old-chromium-smoke.mjs` opens one | high | books | `components/appHosted/*`, `model/Collections.tsx` |
| A book's page in the app offers Download (the BloomPUB, or the format that `?formats=` names) with the file's size, and "Details on BloomLibrary.org", which opens outside the app. | tested | `appHostedLibrary.e2e.ts`: Download links to the BloomPUB, or to the `.bloomSource` for `?formats=bloomSource`, with the size that the file's server gives; no Download when the uploader hid the BloomPUB; the link is the same address out of `/app-hosted-v1/`, marked `external=true`; unit: `components/appHosted/AppHostedUtils.test.ts` (size) | high | page | `components/appHosted/AppHostedDownloadButton.tsx`, `components/BookDetail/BookDetail.tsx` |
| After Download, the downloading page offers what to do next. (?) | none | | low | page | `components/appHosted/AppHostedDownloadingPage.tsx` |

## Embedding the library in another site

| Behavior | State | Test now | Cost | Backend | Sources |
| --- | --- | --- | --- | --- | --- |
| A page that embeds the library shows the collection that its Contentful settings allow for its domain, and refuses any other. | tested | `embedding.e2e.ts` (fake library): a domain's settings show the collections that match their patterns (case aside) and refuse another with "Embedded is not supported for embed-<urlKey>", show any collection when they list none, and do not let a frame that names another domain in; a collection's own settings show it while enabled, refuse it while not ("… is not enabled."), refuse a collection that they do not name ("Mismatch between the embed settings, …"), and a collection with neither kind of settings is refused; unit: `components/Embedding/EmbeddingHost.test.ts` (`doesNameMatchPattern`) | medium | page | `components/Embedding/EmbeddingHost.tsx` |
| Embedded, the library shows no breadcrumbs, no Translate button, no statistics and no report. | tested | `embedding.e2e.ts` (fake library): a book's page under a collection's address shows the breadcrumbs "Home › <collection>" outside a frame and none in one, and a collection's statistics and report pages show the error page in a frame while the statistics page shows outside one; `bookPageButtons.e2e.ts` (fake library): an embedded book's page offers READ and no Translate | low | page | `components/BookDetail/BookDetail.tsx`, `components/Routes.tsx` |

## The site's language

| Behavior | State | Test now | Cost | Backend | Sources |
| --- | --- | --- | --- | --- | --- |
| The site shows its own text in the browser's language when it has a translation, and in English otherwise. | tested | `siteLanguage.e2e.ts` (fake library): in a French browser (fr-FR) the header's tabs show the French that the translation files give ("Lire", "Ressources") and "About", which they leave out, in English; in a browser whose language has no translation files (sw-KE) every tab is in English; unit: `localization/GetLocalizations.test.tsx` (which files it asks for and keeps) | medium | page | `localization/LocalizationProvider.tsx`, `localization/GetLocalizations.ts` |
| Collection names come in the site's language where Crowdin has them. | tested | `siteLanguage.e2e.ts` (fake library): in a French browser, a collection's banner heading and breadcrumb, a row of books and a collection card show the French that the translation files give for "collection.<urlKey>", and a row and a card that they do not translate keep Contentful's name; with no translation files, every name is Contentful's | low | page | `localization/CollectionLabel.tsx` |
| The site keeps working while Google Translate translates it. | tested | `googleTranslate.e2e.ts` | medium | page | `index.tsx` |

## Content pages and old addresses

| Behavior | State | Test now | Cost | Backend | Sources |
| --- | --- | --- | --- | --- | --- |
| A Contentful page (`/page/...`, such as Resources, About, Downloads, Terms of Use) shows its content, with its own browser tab title. | tested | `contentPagesAndOldAddresses.e2e.ts` (fake library): its label as its heading unless the entry hides it, its Markdown or else its rich text, "Bloom Library: <label>" as the tab's title, found by its urlKey under any breadcrumbs and in Contentful's preview, and a link in its text to another page of the site opens without loading the site again | medium | page | `components/pages/ContentfulPage.tsx` |
| Old and short addresses (`/downloads`, `/about`, `/terms`, `/browse/detail/<id>`, `/readBook/<id>`, `#/...`, `/create/...`) go to the pages that replaced them. | tested | `contentPagesAndOldAddresses.e2e.ts` (fake library): every short address of a Contentful page (`/download`, `/downloads`, `/installers`, `/about`, `/terms`, `/support`, `/sponsorship`, `/bloom-reader`, `/bloompub-viewer`, `/artofreading`, `/bloom-reader-privacy-policy`, `#/artofreading`, `/page/create/...`) reaches its new address and shows the page; `#/terms` shows the Terms of Use at `/`; `/browse/detail/<id>` and `#/browse/detail/<id>` show the book's page; `/readBook/<id>` opens READ; `/browse`, `/landing` and `/books` show the home page; `/create` shows Resources; `.../release-notes` leaves for the docs site's release notes. `/create/<collection>`: `homePage.e2e.ts` | medium | page | `components/Routes.tsx` |

## Outside this order's scope, listed because tests exist

These pages are for moderators and for the people who follow a collection's use. They depend on
the backend as much as the pages above, so the rows say what is checked.

| Behavior | State | Test now | Cost | Backend | Sources |
| --- | --- | --- | --- | --- | --- |
| The grid's Level column shows each book's level, and its Level filter shows the books at one level. | tested | `gridLevel.e2e.ts` | medium | books | `components/Grid/*` |
| The grid's address keeps its columns, sorting, widths and filters. | tested | unit: `components/Grid/gridUrlConfig.test.ts`, `components/Grid/useGridConfigInUrl.test.tsx` | medium | page | `components/Grid/*` |
| A collection's statistics page asks for each set of reading statistics once, and shows each screen from them. | tested | `statsRequests.e2e.ts` (fake library); unit: `connection/StatsResponseCache.test.ts` | medium | functions | `components/statistics/*` |
| Bulk Edit's Publisher, Original Publisher, Notes, Request Harvest, Hide Books (and un-hide) and Rebrand (and its removal) set their field in every book that the grid's filter finds, and in no other book, and leave the book's other fields as they were. | tested | `bulkEdit.e2e.ts` (fake library): "Bulk Edit sets a field of every book that the filter finds", one test for each operation, checks every saved field of the books found and of a book left out | high | books | `components/BulkEdit/BulkChangeFunctions.ts` (`ChangeColumnValueForAllBooksInFilter`), the panels in `components/BulkEdit/` |
| Bulk Edit's Tags and Features add a tag or a feature only to the found books that lack it, and remove one that starts with "-" only from the books that have it; a tag without a prefix becomes `tag:`. | tested | `bulkEdit.e2e.ts` (fake library): "Bulk Edit adds or removes a tag or a feature only where it changes the book" checks which books are written and what each has after | high | books | `components/BulkEdit/BulkChangeFunctions.ts` (`AddTagAllBooksInFilter`, `AddFeatureToAllBooksInFilter`) |
| Bulk Edit offers its operations only to a moderator: someone who is not signed in is told to sign in, and a signed-in user who is not a moderator gets a notice in place of the panel. | tested | `bulkEdit.e2e.ts` (fake library, with a made-up user) | high | sign-in | `components/BulkEdit/BulkEditPage.tsx`, `components/BulkEdit/BulkEditPanel.tsx` |
| Bulk Edit's button stays disabled, with "Filter the target set down first.", until the grid is filtered down from every book. | tested | `bulkEdit.e2e.ts` (fake library) | high | page | `components/BulkEdit/BulkEditPanel.tsx` (`notFilteredYet`) |

## Rows where a test may not be worth it

- **Footer links, sponsor's image, browser tab title, rebrand notice**: they show what the code
  declares; a test would only restate it. A look at the page checks them.
- **Share**: it opens social.bloomlibrary.org in a new window; a test could check only the link.
- **Pages read sent to analytics**: the analytics service is blocked in tests, so a test could
  check only that an event was raised, which bloom-player's own tests are closer to.
- **The downloading page in the app**: Bloom Reader shows it; its value is in the app, which
  BloomReader's own tests reach.
- **The raw book data panel**: a moderator's debugging aid.

## Tests that would not run against Supabase as they are

- **The fake library** (`byLanguageGroups.e2e.ts`, `statsRequests.e2e.ts`, `bookPageButtons.e2e.ts`, `languageTopicLevelFeaturePages.e2e.ts`,
  `bulkEdit.e2e.ts`, `fakeLibraryWrites.e2e.ts`) answers Parse's REST requests (`/parse/classes/books`, `language`,
  `tag`, `functions/...`), and a made-up user's sign-in through Firebase and Parse's `bloomLink`,
  `users` and `roles`; a change of a book is a Parse PUT of `/parse/classes/books/<id>`. Against Supabase the site
  sends PostgREST requests and RPCs to Supabase instead, which the fake does not know, so it fails
  the test on the first one. The statistics endpoints are api.bloomlibrary.org's; they keep
  working while the functions move only if the addresses and the request's shape stay the same,
  and the request carries a Parse query (`$regex`, `$score`; item C3 of `SWITCHOVER-READINESS.md`).
- **Books that a test makes on dev** (`bookOwnerControls`, `downloadForEditingPermissions`,
  `missingFontNotice`, `myBooksPermission`, `staffControlsTags`, `readQuizAnswers`,
  `readViewLinks`, `bookPageDownloadsOnDev`): the `devBooks`
  fixture writes and deletes Parse records with Parse's REST API, signed in as the test accounts,
  and keeps dev's harvester off them with a harvester version that Parse holds. A site that reads
  from Supabase does not see those books until the sync copies them, and the sync (E4 in
  `SWITCHOVER-READINESS.md`) is a later milestone.
- **Tests that change the server's answer in the browser** (`titleLineBreaks` through
  `giveBookTitle`, `gridLevel` through `giveNextGridPageTags` and `withGridQuery`) match Parse's
  path and read Parse's JSON (`allTitles` as a JSON string, `tags`). Supabase's answers have
  another path and shape.
- **The guard in `fixtures.ts`** knows only Parse's servers: it refuses production's Parse and
  lets dev's through. Against Supabase it would let any request to production's database through.
- **Book ids**: `readScrollWithoutSlide.e2e.ts` opens dev's book by its Parse id, and the link
  service worker (`book-navigation-interceptor-sw.js`, which `readViewLinks` uses) finds a book by
  querying Parse directly (C5). These keep working only if the Supabase books keep Parse's ids and
  the service worker gets a Supabase path.
- **Sign-in and permissions**: `helpers/account.ts` signs in through FirebaseUI, then Parse.
  Pull request 621 keeps Parse for sign-in, so these run until the auth milestone.
  `letSiteAskBloomApiAboutPermissions` sends Parse's session token to the API's
  `/books/<id>/permissions`, which pull request 21 of bloom-core-supabase ports, and
  `letSiteDeleteBooksThroughBloomApi` sends it to the API's `DELETE /books/<id>`.
- **Unit tests**: `connection/LibraryQueryHooks.test.ts` runs Parse queries on a Parse unit-test
  server, and `connection/SplitString.test.ts` and `connection/LibraryQueryHooksFast.test.ts`
  check the Parse query that a search builds. The Supabase branch adds tests of its own query
  builder.
- **Tests that read only through the site** (`googleTranslate`, `libraryWidgets`) run against
  either backend, as long as dev's data has the books that they look for (widget books, a
  language with books). Search ranking differs (A1), which `libraryWidgets` does not depend on.

## What it would take for the same tests to run against either backend

1. **A fake library for each backend, behind one declaration.** Keep `fakeBook`,
   `fakeCollection` and `fakeLanguage` as they are, and give the fake a second answerer that runs
   the declared records as PostgREST queries and the RPCs that the Supabase layer calls (the
   branch's `src/data-layer/test/fakeSupabaseQuery.ts` is a start). The fixture picks the
   answerer from `VITE_DATA_LAYER_IMPL`, so a test runs unchanged on both.
2. **`devBooks` writes through the backend that the site reads.** Give `helpers/devBooks.ts` a
   Supabase writer (a service key for a test project, or an Edge Function for test books), with
   the same `make`, `findHarvestedBookWithPdf` and clean-up, and a way to keep the harvester off a
   made book that does not depend on Parse's fields.
3. **Answer changes by meaning, not by Parse's shape.** `giveBookTitle` and
   `giveNextGridPageTags` take the book and what to change; each backend's answerer knows how to
   find that book in a response and rewrite it.
4. **A guard per backend.** `devSite.ts` lists, for each backend, the dev and production
   addresses, and `fixtures.ts` refuses production's for whichever backend the run uses.
5. **Books by meaning, not by id.** A test that needs one of dev's books finds it by what it is
   (title, instance id) through a helper, not by a Parse id.
6. **Run the suite twice in CI** while both backends live: once as today, once with
   `VITE_DATA_LAYER_IMPL=supabase` against a Supabase project with dev's data, so that a
   behavior that differs shows as a failing row in the second run.
