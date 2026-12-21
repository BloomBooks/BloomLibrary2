# Notes for agents working in BloomLibrary2

## Issue tracker

Work is tracked in the Bloom YouTrack: https://issues.bloomlibrary.org/youtrack

- Ticket ids look like `BL-12345`, and branch names start with the ticket id (e.g. `BL-17000-relogin`).
- Use the `youtrack-api` skill to read cards and post comments on them.

## End-to-end tests

A change to what a page shows from its books or its Contentful entries (a collection's layout, its
rows or cards, its counts, how it sorts or filters, a new Contentful field) can be tested end to end
in a real browser with no real server and no password: the `fakeLibrary` fixture runs the site
unchanged against collections, books and languages that the test declares. Reach for it before
mocking React hooks in a unit test, and before deciding that such a behavior can only be checked by
hand against dev or production data. `e2e/byLanguageGroups.e2e.ts` is an example.

Before writing or changing a test in `e2e/`, read `e2e/README.md`, in particular "Every step is a
helper call": a test says what happens, and the helpers in `e2e/helpers/` say how. A test about
what a page does with its data runs on the fake library (`fakeLibrary` fixture), which answers
Parse, Contentful and S3 from data that the test declares; see "The fake library" there.

## Browser support

The site must run in the oldest browsers in `package.json`'s `browserslist`, currently Chrome 64,
because Bloom Reader shows the app-hosted library (`/app-hosted-v1/...`) in old Android WebViews
(BL-17113). Chrome 64 is the floor because Vite's output is ES modules with dynamic `import()` and
`import.meta`; anything older would need a legacy bundle.

- **Syntax:** the build lowers newer syntax (e.g. `?.`) for those browsers automatically.
- **JavaScript APIs:** `@vitejs/plugin-legacy` (modern chunks only) adds the core-js polyfills that
  our code and dependencies need, chosen from what they use. That covers e.g. `Object.fromEntries`
  (contentful) and `Promise.allSettled` (Vite's preload helper).
- **Not covered by polyfills:** `Intl` and DOM features. `Intl.Locale` (Chrome 74; needed by
  react-intl's intl-messageformat) is polyfilled separately, and only downloaded where missing:
  see `src/index.tsx`. Before using a newer DOM API or CSS feature (e.g. `element.scrollTo`,
  `ResizeObserver`, flexbox `gap`, `aspect-ratio`), check MDN's compatibility table.
- **Layout:** older Chrome draws an svg `<img>` that has only a `width`, inside a flex box, at the
  svg's intrinsic height. `src/theme.tsx` fixes this for MUI buttons' `startIcon`
  (`align-self: center`); do the same for such an image in another flex box.

`browserslist` is the one place the versions are set. To change it, change these together:

- `browserslist` in `package.json`, which `vite.config.ts` and the smoke test read.
- `branchPoints` in `scripts/old-chromium-smoke.mjs`: where to find that Chromium build.
- Bloom Reader's `WebViewVersion.LIBRARY_MINIMUM` (BloomReader repo), which `BloomLibraryActivity`
  uses to tell users with an older WebView to update before opening the library. It must not
  accept a WebView older than the Chrome entry here.

The site also serves its own copy of bloom-player (`public/bloom-player`, from the `bloom-player`
package) for "Read". bloom-player has its own, lower, minimum; see "Browser support" in
bloom-player's AGENTS.md. Bloom Reader's reader minimum (`WebViewVersion.READER_MINIMUM`) follows
bloom-player's, not this one.

`pnpm test:old-chromium` checks the built site in that oldest Chrome; see Preflight checks below.
To look at a page yourself, serve a build (`vite preview --host`) and open `/app-hosted-v1/langs`
in an old Chromium build or an Android emulator with an old WebView.

## Preflight checks

Checks `preflight` runs in this repo, in addition to its own steps.

### The site still runs in the oldest supported browser

See Browser support above. This runs the built site in that real old Chromium, which is the only
way to catch an API or a dependency that needs a newer Chrome than `browserslist` says.

- **When it applies:** the diff changes anything that goes into the built site: anything under
  `src/` or `public/`, the `dependencies` in `package.json` (or their versions in
  `pnpm-lock.yaml`), `vite.config.ts`, or the `browserslist` entry.
- **What to run:** `pnpm build`, then `pnpm test:old-chromium`. The first run downloads that
  Chromium (about 120 MB) into `node_modules/.cache`; after that a run takes seconds. It needs the
  internet, since the pages load real data from bloomlibrary.org's servers. It runs on Windows and
  Linux only (it has no Chromium download for macOS), and has been used on Windows. On a Mac,
  report it as a check this machine can't run.
- **What passing means:** it ends with "All pages ran in Chrome NN" and exits 0. It walks through
  the app-hosted library as a Bloom Reader user does (the language list and its search, a
  language's books, a book's page, Read Online), then loads the home page. A step fails if the page
  never shows its content, or if anything throws or logs `console.error`. A failure caused by the
  servers being down shows up in current Chrome too; check there before blaming the code.
