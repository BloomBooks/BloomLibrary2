# Notes for agents working in BloomLibrary2

## Issue tracker

Work is tracked in the Bloom YouTrack: https://issues.bloomlibrary.org/youtrack

- Ticket ids look like `BL-12345`, and branch names start with the ticket id (e.g. `BL-17000-relogin`).
- Use the `youtrack-api` skill to read cards and post comments on them.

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

- `browserslist` in `package.json`, which `vite.config.ts` reads.
- Bloom Reader's `WebViewVersion.LIBRARY_MINIMUM` (BloomReader repo), which `BloomLibraryActivity`
  uses to tell users with an older WebView to update before opening the library. It must not
  accept a WebView older than the Chrome entry here.

The site also serves its own copy of bloom-player (`public/bloom-player`, from the `bloom-player`
package) for "Read". bloom-player has its own, lower, minimum; see "Browser support" in
bloom-player's AGENTS.md. Bloom Reader's reader minimum (`WebViewVersion.READER_MINIMUM`) follows
bloom-player's, not this one.

To check a change in a real old browser, serve a build (`vite preview --host`) and open
`/app-hosted-v1/langs` in an old Chromium build or an Android emulator with an old WebView.
