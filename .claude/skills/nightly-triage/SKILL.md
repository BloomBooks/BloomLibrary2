---
name: nightly-triage
description: Triage a nightly CI run of Bloom Library (BloomLibrary2) and record each failure on its YouTrack card, tagged "Nightly Failure" — a comment on the card that already covers that test, moving it back to Ready For Work if it was closed or its fix did not hold, or a new card for a failure nobody has seen — then write a brief summary for the team. Use when asked to "investigate the nightly failure", "what was last night's failure?", "look at last night", "triage the nightlies", or "investigate recent nightly failures" in BloomLibrary2.
---

# Nightly triage (Bloom Library)

This is Bloom Library's version of BloomDesktop's nightly-triage skill
(`.claude/skills/nightly-triage/SKILL.md` in BloomBooks/BloomDesktop), adapted from bloom-player's.
The three keep the same steps, so that the Greenhouse triages every repository's nightly runs in the
same way; what differs is the repository, the workflow's one job, its suites and its artifacts.

Every nightly failure has one YouTrack card, tagged **Nightly Failure**. The card is where everyone
sees which nightly failures have been looked at and where each one stands, and each night the test
fails again adds a comment to it. This skill keeps those cards up to date. It is triage, not
investigation: find out *what* failed and *whether a card already covers it*, take a first look,
and record that. Do not chase root causes, write fixes, or gather in-depth details here. That work
goes on the card and on a branch.

Talk to YouTrack as the `youtrack-api` skill says. Every comment and description starts with its
attribution line.

## The nightly run

`.github/workflows/nightly.yml` has one job, `nightly`, on ubuntu-22.04 (the newest Ubuntu that still publishes the GConf library that Chrome 64 needs). It runs three suites, each
in a step of its own. Each runs even when one before it failed:

| Suite | Step | Results in `nightly-test-results` |
| --- | --- | --- |
| Unit tests (vitest, `**/*.test.ts` and the like) | Run unit tests | `vitest-junit.xml` |
| Old-Chrome check (`pnpm test:old-chromium`, `scripts/old-chromium-smoke.mjs`) | Run the old-Chrome check | none: the step's log is its result |
| End-to-end tests (`pnpm test:e2e`, `e2e/*.e2e.ts`) | Run end-to-end tests | `e2e-junit.xml`, `e2e-results.json` |

The old-Chrome check runs the built site (step "Build the site") in the oldest Chrome that
`browserslist` names, as "Browser support" in AGENTS.md says; it does not run when the build
failed. Its log names the step that failed (the language list and its search, a language's books,
a book's page, Read Online, the home page) and what the page showed. Its pages load real data from
bloomlibrary.org's servers, so a failure there can be the servers' and not the site's: see
"Preflight checks" in AGENTS.md. Its `**Test:**` line names the check and its step, such as
`scripts/old-chromium-smoke.mjs` › "language search".

The end-to-end tests run this checkout's site against dev.bloomlibrary.org's data, as
`e2e/README.md` says; a test that fails because dev's data or services changed is still a nightly
failure. The nightly runs them with `--retries 2`. A test that passed only on a retry shows as
passed in the JUnit file and as `"flaky"` in the JSON report, and the nightly's Slack report names it
under "Passed only on a retry".

The `nightly-test-results` and `playwright-report` artifacts are uploaded on every run and kept 14
days. `playwright-report` holds the end-to-end tests' HTML report (`playwright-report/`) and their
`test-results/` folder, with the trace and screenshot of each failed attempt, including the failed
first attempt of a test that passed only on a retry.

## 1. Find the runs to look at

Triage the run the developer names. When they name none, take the newest nightly run. The
Greenhouse Supervisor bot starts the nightly each night with `gh workflow run`, so a nightly run is
a run of `nightly.yml` on master whose event is `workflow_dispatch`:

```
gh run list --repo BloomBooks/BloomLibrary2 --workflow nightly.yml --branch master --limit 10 --json databaseId,createdAt,conclusion,headSha,attempt,event
```

A developer's own run of the workflow on master counts too.

A run that someone reran (`attempt` above 1) keeps its id, and `gh run list` and `gh run view` show
its latest attempt. Triage its first attempt: a pass on a rerun does not undo the first attempt's
failure. So for such a run, add `--attempt 1` to the `gh run view` commands of this step and step 2,
and take its conclusion from `gh run view <id> --repo BloomBooks/BloomLibrary2 --attempt 1 --json
conclusion`. (Step 7 compares the attempts in its own way.) Every attempt uploads its results
under the same artifact name, so a rerun's `nightly-test-results` may hold a later attempt's
results: for a rerun, skip the search for retried tests below, and name what failed from the first
attempt's failed steps alone.

Whether the run passed or failed, find the tests that passed only on a retry. Download the run's
`nightly-test-results` artifact (`gh run download <id> --repo BloomBooks/BloomLibrary2 --name
nightly-test-results --dir <folder>`) and list each test whose `status` is `"flaky"` in
`e2e-results.json`. Don't rely on the Slack report for them: a run started
without `post_report` has no report, and a failed step's log does not show a suite that passed. Such
a test did not fail the night, but it is a flaky test, and the no-flaky-tests rule applies: give it
a card as a failure (steps 3 and 4), saying that it passed only on a retry.

If the run passed, handle its flaky tests as above, close or comment on cards as step 7 says, and
stop.

## 2. For each failed run, name what failed

```
gh run view <id> --repo BloomBooks/BloomLibrary2 --json jobs        # the failed steps
gh run view <id> --repo BloomBooks/BloomLibrary2 --log-failed       # the failing steps' logs
```

- The report step's message (`* ✅` / `* ❌` lines) gives each suite's counts. That step
  succeeds on a night that failed, so `--log-failed` leaves it out: read it with
  `gh run view <id> --repo BloomBooks/BloomLibrary2 --log | grep "Compose the nightly report"`.
- Playwright failures start at `  1) [chromium] › <spec>:<line>:<col> › <title>`. The 40 lines
  after that give the error and the source line.
- vitest failures start at ` FAIL  <file> > <title>`.
- An old-Chrome check failure is the last lines of its step's log: the step that failed and what the
  page showed, or what threw or logged `console.error`.

Account for every step that `--json jobs` shows as failed, not only the failed tests: a step that
runs no test, such as the build or the Slack post, fails the nightly too. Each such failure gets a
card like a failed test (steps 3 and 4), whose `**Test:**` line names the job and the step, or the
summary (step 5) says in one line why it needs none.

## 3. Find each failure's card

Every card has a `**Test:**` line naming each test it covers, as the spec file and the test's title.
The line is usually in the description but can be in a comment, so read both; when a card has more
than one `**Test:**` line, the newest one is the one that counts. Search the tagged cards, closed
ones included, for the test's title, then for its spec file:

```
/issues?query=tag:%20%7BNightly%20Failure%7D%20%22<words from the test title>%22&fields=idReadable,summary,description,comments(text,created),customFields(name,value(name))
```

A failure that is not tied to one test (a whole suite crashed, the build failed) has a card whose
`**Test:**` line names the suite, or the job and step; search for that.

When the tagged search finds nothing, search all BL cards for the test's title, because a developer
may have filed the failure as an ordinary bug. When an untagged card clearly covers the failure,
use it instead of making a new card: tag it Nightly Failure (POST `{"id":"104-289"}` to
`/issues/<id>/tags`), add the `**Test:**` line to its description after the attribution line if it
has none, and go on with it as below.

Then decide which of these it is. When the card is Closed, or its fix has merged and it is in Ready
For Testing, Waiting for build or Waiting for publish, it is one of the last three:

- **Seen again:** a card covers this test and it failed the same way. Comment on the card.
- **Same test, new symptom:** a card covers this test but it failed in a different way. Comment
  on the card with the new symptom. Make a new card only if the cause is clearly different.
- **The fix did not hold:** the nightly ran with the card's merged fix. Comment that the test failed
  again after the fix, and move the card back to Ready For Work (below). When step 7 closed the card,
  no fix was made: say instead that it failed again after the nightlies that closed it passed.
- **The nightly did not have the fix:** its commit is older than the card's merged fix, so the
  failure says nothing about the fix. Comment that, and leave the card's State as it is. A comment
  on a Closed card makes YouTrack move it to Incoming, so set such a card back to **Closed**
  afterwards.
- **New:** no card covers it. Make one (step 4).

**Whether a nightly had the fix:** it did when the merge commit of every merged pull request of this
repository that the card links as its fix (`gh pr view <url> --json mergeCommit`) is in the commit
that the nightly ran: `git merge-base --is-ancestor <merge commit> <headSha>` exits 0, after a
`git fetch`.

**Moving a card back to Ready For Work:** comment first, because a comment on a Closed card moves it
to Incoming. When the card has no Kanban Board, set one as for a new card (step 4), because YouTrack
refuses Ready For Work without it. Then set the State and clear the Assignee with one POST to
`/issues/<id>`. A card that is assigned to someone counts as theirs, so nobody else would take it
up; the comment names the person whom this takes off the card.

```
{"customFields":[
  {"name":"State","$type":"StateIssueCustomField","value":{"name":"Ready For Work"}},
  {"name":"Assignee","$type":"SingleUserIssueCustomField","value":null}]}
```

One cause can break several tests at once; give them one card and list each test on its
`**Test:**` line.

**A card that fails the nightly is no longer one to live with or close.** When you comment on, tag
or reopen a card whose Bot Recommendation is "Live with for now" or "Close", or whose Kanban Board
is "Issues We'll Live With for now", because its failure failed the nightly, clear Bot
Recommendation and, when it is on that board, move it to the current sprint of the Bloom Kanban
board (step 4), with one POST to `/issues/<id>`, and say so in the comment.

A first look means about one level down, no deeper: the error and the source line from the log,
plus the failed test's screenshot or trace from `playwright-report`:

```
gh run download <id> --repo BloomBooks/BloomLibrary2 -n playwright-report -D <scratchpad folder>
```

For a trace, unzip `trace.zip` and read its `test.trace` (test steps) and `0-trace.trace`
(console), or open it with `pnpm exec playwright show-trace <trace.zip>`. Once a sentence or two
describes the failure, stop there. Delete the downloaded artifacts when you are done.

To see a failure on your own machine:

```
pnpm install
pnpm exec vitest run <file> -t "<title>"                 # a unit test
pnpm build && pnpm test:old-chromium                     # the old-Chrome check (Windows or Linux)
pnpm test:e2e:install-browser                            # once
pnpm exec playwright test e2e/<spec> -g "<title>"        # an end-to-end test
```

The end-to-end tests that sign in need the passwords that `e2e/README.md` names.

## 4. Write it on the card

**A comment on an existing card** says which nightly failed, as a link to the run, and how:

```
Failed again in the 2026-11-14 Bloom Library nightly ([run 43210987654](https://github.com/BloomBooks/BloomLibrary2/actions/runs/43210987654)), the same way as before.
```

Add a sentence when the symptom is new, or when the first look found something that the card does
not say yet. Don't repeat what the card already says.

**A new card:**
- Summary: `Nightly (Bloom Library): ` and then what fails, in a few plain words
  (`Nightly (Bloom Library): the language list's search does not narrow the list`).
- Type **Bug**, State **Incoming**, Reporter Name **Nightly Test Failure**, and Kanban Board the
  current sprint of the **Bloom Kanban** board, read from `/agiles?fields=name,currentSprint(name)`.
  Set them with a POST to the issue's `customFields`; Kanban Board is a
  `SingleVersionIssueCustomField`, and Reporter Name is a `SimpleIssueCustomField` whose value is
  the plain string. A command (`/commands`) can't set Kanban Board.
- The tag **Nightly Failure**: POST `{"id":"104-289"}` to `/issues/<id>/tags`. Don't tag through a
  command: `tag {Nightly Failure}` makes a new private tag named with the braces.
- Description, after the attribution line. Its first line names the Bloom Library that the run
  tested: the site has no version of its own in the repository (`package.json` has none), so the
  line names the branch, the commit that the run tested as a link, and that commit's date
  (`gh api repos/BloomBooks/BloomLibrary2/commits/<headSha> --jq .commit.committer.date`):

  ```
  **Found in** Bloom Library (master, [ddbc4f2a81](https://github.com/BloomBooks/BloomLibrary2/commit/<full sha>), 2026-12-21)

  **Test:** `scripts/old-chromium-smoke.mjs` › "language search"

  **Failed:** 2026-12-22 ([run 43013004427](https://github.com/BloomBooks/BloomLibrary2/actions/runs/43013004427))

  <the assertion that failed, and what the first look shows, labelled as a first look>

  <what is not yet known>
  ```

Keep both brief. Do not paste stack traces or log dumps. Short identifiers (a test name, a commit)
are fine.

Also look at any open PR that a card links, and say on the card when its state has changed
(merged, closed).

## 5. Write a brief summary for the team

A triage that found something ends with a very short summary, which goes in the thread of the
nightly's own report in Slack's #bloom-team-developers, so the team sees that the night was looked
at. When a Greenhouse Worker runs this skill, the Greenhouse posts the summary there. When a
developer runs it, put the summary in your report so the developer can post it. If the run passed,
write no summary: the nightly's own report already says it passed.

Keep it to a few lines: `[Claude triage]` on a line of its own, then which run was covered, then
one line per failure saying whether it is new, seen again, failed again after its fix, or failed in
a run that did not have its fix yet, with a short name and its card. When step 7 leaves cards to
the testers, one last line names them. For example:

```
[Claude triage]
Last night's Bloom Library run failed in the old-Chrome check, new: the language list's search did not narrow the list. [BL-17099](https://issues.bloomlibrary.org/youtrack/issue/BL-17099)
```

No stack traces, no log excerpts.

## 6. Report

Tell the developer what each run showed, and which cards you commented on, moved back to Ready For
Work, made or closed. For each new or unexplained failure, say plainly that its cause is still open.
Whether and when to investigate it further is a separate decision, and it is the developer's.

Never present waiting to see whether a failure recurs as an option. A test that failed without a
code change to explain it is already flaky.

## 7. Close a card whose test has passed since

A card tagged Nightly Failure that is not resolved is closed when its test passed in every nightly
after the last one that failed it or could not show a pass, and there is at least one such nightly,
unless someone is at work on the card: it is In Progress, or a pull request that it links is open.
When its `**Test:**` line names several tests, every one of them must have passed in each of those
nightlies. A nightly that cannot show a pass is no failure, so it does not reopen anything; it only
means that the count of passing nightlies starts after it.

A nightly passed a test only when all of these hold:

- Its results in `nightly-test-results` name the test itself as passed: `vitest-junit.xml`
  or `e2e-junit.xml`, and, for a Playwright test, its JSON report gives it the
  status `expected`, not `flaky` (passed only on a retry). A test that was skipped, left out of the
  run, or missing from its results did not pass, and a run that succeeded does not count on its
  own. A nightly whose results have expired cannot show a pass. The old-Chrome check has no
  results file: it passed when its step "Run the old-Chrome check" concluded `success` in
  `gh run view <id> --json jobs`, and a nightly whose check was skipped cannot show a pass.
- The `nightly` job finished on its own: in `gh run view <id> --json jobs`, its conclusion is
  `success` or `failure`, not `cancelled` or `timed_out`.
- The job was not rerun: compare it with `gh run view <id> --attempt 1 --json jobs`; when the job's
  id is the same, it ran once.
- The test is not marked to fail (`test.fail()`) or to be skipped in the commit that the nightly
  ran (its `headSha`).

Add a comment that names the run that failed and each later run in which the test passed, then set
the card's State to **Closed**. When the test fails again, step 3 moves the card back to Ready For
Work.

Do not close a card whose fix has merged while its State is **Ready For Testing** or **Waiting for
build**, even when its test has passed in every nightly that this step asks for: the testers close
it. Add the same comment, but end it by saying that this triage would close the card because its
test has passed, and leaves it open in case someone planned to test it. Skip the comment when the
card already has one like it from after its test last failed. The summary (step 5) names the cards
left to the testers, all in one line. A card in Waiting for publish is already resolved, so this
step does nothing with it.

## Limits

- Make or reopen cards only for nightly failures, as above. Don't make branches or fixes without
  asking.
- Close a card only as step 7 says. Any other card closes through the usual review and testing of
  its fix.
- Don't dispatch a CI run.
- Commit and push only as the developer directs.
- Never treat "it passed on a rerun" as an outcome. Passing in the nightlies after a failure closes
  a card only as step 7 says, and never recommend waiting for a failure to recur.
