# Worklog: what each stage caught while this repo was built

> This log was written when the demo app and the gate scripts lived in one repo. The repo now holds only the gates. The paths `src/`, `test/`, `e2e/` and `docs/conjunction/` below belong to the demo app, which is not in the repo.
>
> It was written in Korean and translated. The script messages were translated at the same time, so the quoted output below shows the English wording rather than the literal text printed at the time.

This is a record of applying the flow this harness argues for (TC → implement → gates → mutation → separate verification) to the harness itself. It is one case with nothing to compare against, so it is not evidence that this approach is better. What it shows is that each stage caught a different kind of problem.

Implementation, tests and reviews were done by an AI coding agent (Claude Code). Design and scope decisions were made by a person. Every number and output below comes from a real local run (Node 22).

## Sequence

| # | Stage | What was done | Result |
| --- | --- | --- | --- |
| 1 | Design | Wrote down the per-stage verification, the `Verify` values, the list of gates and the folder rules | Cut the scope to "gates that need no AI + mock app + e2e + mutation" |
| 2 | TC | Wrote 4 TCs in `docs/conjunction/qa.md` | Expected Result states boundary inclusion, empty input and request failure |
| 3 | Implement | App, MSW handlers, unit tests, e2e, `checkTcCoverage` | See "What the gates caught" |
| 4 | Mock app + e2e | Started `dev:mock` and checked it with Playwright | See "What build and e2e caught" |
| 5 | Mutation | Full Stryker run | 92.31%. See "What mutation caught" |
| 6 | Separate review | An agent separate from the implementing session reviewed the code alone. It wrote bypass inputs and ran them | 2 Critical, 8 Warning. See "What the separate review caught" |
| 7 | Fix and re-verify | Fed the reviewer's bypass inputs back in to confirm they are blocked | 71 unit tests, 2 e2e, mutation 97.87% |
| 8 | Second review, of the fixes | Reviewed only the fix commit from step 7 | 1 Critical, 5 Warning. See "What the second review caught" |
| 9 | Fix and re-verify | Same method | 78 unit tests, 2 e2e, mutation 96.67% |
| 10 | Third review | Reviewed only the fix commit from step 9. Scope narrowed to "paths that pass silently" and false positives that would really be hit | 2 Critical, 3 Warning. See "The third review and the change of approach" |
| 11 | Change of approach | Stopped patching regexes and switched to comparing against runner reports | Re-ran every bypass input from the three reviews |
| 12 | Scope adjustment | Removed the agent prompts, added weekly metrics and the operating doc | 86 unit tests, 2 e2e, mutation 96.05% |
| 13 | Fourth review and fixes | Reviewed only the commit from step 12. Same scope (silent passes, false positives, metric definitions, overstated docs) | 1 Critical, 6 Warning. See "The fourth review". After fixes: 91 unit tests, mutation 96.80% |

## What the gates caught (during implementation, in seconds)

- **typecheck**: In MSW 3 the `onUnhandledRequest` option had been renamed `onUnhandledFrame`. Code written from memory was stopped by the types.
- **unit test**: One test that checked the loading state had a wrong assertion. `findByRole('status')` resolves on the loading text right away, so it does not wait for the count text.

## What build and e2e caught (with every unit test passing)

- **build**: `msw/browser` does not resolve under the Node condition. Client components go into the SSR bundle too, so the build failed. The worker is now loaded only through an `ssr: false` dynamic import.
- **e2e**: The page showed only "Mock API failed to start." React StrictMode ran the effect twice and started the worker twice. The start is now collapsed into one (`test/msw/browser.ts`).

Neither problem shows up in unit tests running in jsdom.

## What mutation caught (with gates, build and e2e all green)

| Surviving mutant | What was not covered |
| --- | --- |
| `body.every(isConjunction)` → `some` | A response that mixes valid and invalid rows |
| `input.trim()` → `input` | The regression where whitespace-only input becomes 0 instead of an open bound |
| `headers: { Accept }` → `{}` | Request headers |
| `split(/\r?\n/)` → `split(/\r\n/)` | The script tests only used CRLF input |
| `^` and `$` removed from `/^([a-z0-9]+)…$/` | Whether a `Verify` token matches as a whole |

Adding tests brought the score to 98.22%. Most of what remained were equivalent mutants, such as a condition around `null > 5`, which is false either way.

## What the separate review caught (at 98% mutation)

The implementer only thought about inputs its own tests passed. The reviewer wrote inputs that bypass the gates and ran them.

| Finding | Reproduction | Action |
| --- | --- | --- |
| `check:tc` counted IDs in comments, `it.skip`, `it.todo` and `test.fixme` as tests | Add a TC with no test, add one comment line, and it passes | Comment lines excluded; a skipped reference is an error. An empty-body test still passes and the README states it as a limit |
| A slightly different table format dropped TCs silently | Header `TC-ID`, a blank line inside the table, a missing leading `\|` | A line that looks like a TC row but was not read is an error. So is a file with 0 TCs |
| Mutation always exited 0, even with surviving mutants | Skip a test and run Stryker | `mutationSummary.mjs` writes surviving mutants to the job summary; nightly has an 80% floor |
| `verify.yml` ran nothing on a PR that only changed source | Editing only `dcaRange.ts` gave an empty pattern | TCs from the test next to a changed file are included; only IDs that exist in `qa.md` are kept |
| The required check names in the README did not match reality | A reusable workflow reports as `gates / static` | Job names simplified, README fixed. Confirming it in Actions remains to be done |
| Changed-file detection for PR mutation missed files at the top of a folder | `**/` in a git pathspec | Use `:(glob)` |
| Mock code and fixture data ended up in the production bundle | Search the build output for a fixture string | A build-time alias points to a replacement module. A second search confirmed 0 hits |
| `postDeploy.yml` ran the specs at HEAD rather than at the deployed commit, and did not report back | From the code | Check out `client_payload.sha`; the claim in the docs was lowered |
| False positives on the separator row `\|-\|-\|` and on tables inside code fences | Run it | Regex fixed, code fences skipped (this fix opened a new hole, see below) |
| Parts of a TC's Expected Result were asserted by no test | The text for negative input; the screen for a malformed 200 response | Component tests added |

The first fix for the mock bundle problem (`dynamic()` inside a ternary) did not work. A rebuild and search showed the string was still there, and only the alias approach brought it to 0. It is a case for checking again, the same way, before writing "fixed".

### Reproduction after the fixes

Trying to bypass with one comment line:

```
  ✗ docs/conjunction/qa.md:17 TC-conjunction-new-thing: Verify lists unit but no unit test has this ID
  ✗ docs/conjunction/qa.md:17 TC-conjunction-new-thing: Verify lists e2e but no e2e test has this ID
```

Trying to bypass with `it.todo` and `test.fixme`:

```
  ✗ src/utils/conjunction/dcaRange.test.ts:54 TC-conjunction-new-thing: a skip/todo/fixme test does not count as a test for the TC
  ✗ e2e/conjunction.spec.ts:42 TC-conjunction-new-thing: a skip/todo/fixme test does not count as a test for the TC
```

A blank line inside the table:

```
  ✗ docs/conjunction/qa.md:18 looks like a TC row but is not part of a TC table, so it is not checked (check the "TC ID" header cell, a blank line inside the table, the leading |)
```

## What the second review caught (in the fixes from the first review)

The fixes opened new holes. Without a second review of the fixed code, they would have shipped.

| Finding | Reproduction | Action |
| --- | --- | --- |
| The fix that skipped code fences silently dropped every TC after an unclosed fence (or a one-line ```` ```cmd``` ````) | Put a TC with no test after such a paragraph, and it passes | Fences get no special handling. An example table being read as real TCs and failing loudly is the chosen trade-off |
| Skip detection only looked at characters on the same line | Changing `it.each([` to `it.skip.each([` skips 3 tests and passes. Conversely, a normal test with "it.skip" in its title was a false positive | Look only at the call, and follow a title on the next line. `describe.skip` and `test.skip()` in a body are not caught; stated as a limit in the README |
| Comment exclusion only worked on a marker at the start of a line | A test inside a multi-line block comment was counted | Track block-comment state across lines |
| Detection of "a line that looks like a TC row" only worked when the ID was in the first cell | In a table with a `No` column first, the rows after a blank line were dropped silently | Detect a cell that holds only a TC ID, in any column |
| PR mutation did not run on a PR that only weakened tests | Test files were being removed from the changed-file list | The source next to a changed test is now a target |
| Even with `cancel-in-progress: false`, a queued run in the same group is cancelled | Documented GitHub behaviour | A push to main gets a group per commit |

Reproduction after the fixes:

```
== a TC after an unclosed fence
  ✗ docs/conjunction/qa.md:24 TC-conjunction-new-thing: Verify lists unit but no unit test has this ID
== it.skip.each
  ✗ src/components/conjunction/ConjunctionSearch.test.tsx:41 TC-conjunction-search-dca-invalid: a skip/todo/fixme test does not count as a test for the TC
== describe.skip (known limit)
check:tc passed: 4 TCs, 24 unit references, 2 e2e references
```

As the scripts grew with these fixes, the mutation score dropped from 97.87% to 95.24%. The newly written comment-handling code was short on tests. Reading the surviving mutants and adding 2 tests brought it to 96.67%. The drop itself served as a signal that new code had fewer tests on it.

## The third review and the change of approach

The second round of fixes opened new holes too.

| Finding | Reproduction |
| --- | --- |
| Block-comment tracking opened on a `/*` inside a string | An `it.skip.each` after the line `const GLOB = 'src/*'` was accepted. Conversely, a normal e2e test using `page.route('**/api/*', …)` failed with "no test" |
| Narrowing skip detection to "before the first quote" missed one-line skips | `for (const n of ['a']) it.skip(...)` was accepted. The previous commit caught it |
| A normal test after a closed `test.skip(cond)` call was misread as skipped | A conditional skip in a body followed by tests generated in a loop failed |
| Widening TC row detection to every cell caught a change-log table | `\| date \| TC-a-one \| change \|` |
| PR mutation targets missed `.test.tsx` and deleted tests | Ran the script in a temporary repo |

Three times in a row the result was "the fix let a different input through". The cause was not any single regex. It was the approach: reading JavaScript source with line-level regexes to guess which tests run. The first review had already suggested comparing against the runner's JSON output; that was put off as too large a change, and the call was wrong.

What changed: `check:tc` does not read source. For unit tests it looks at the test titles and statuses in the Vitest JSON report, and for e2e at the listing and `expectedStatus` from `playwright test --list --reporter=json`. All the code that guessed at comments, strings, block comments and the shapes of skip calls was deleted. As a result `describe.skip`, previously listed as a limit, is caught too.

Feeding the inputs from all three reviews back in:

```
== /* in a string + it.skip.each, a skip inside a one-line describe, a skip in a loop, describe.skip
  ✗ docs/conjunction/qa.md:17 TC-conjunction-new-thing: Verify lists unit but no unit test has this ID
  ✗ src/utils/conjunction/zz.test.ts TC-conjunction-new-thing: a skip/todo/fixme test does not count as a test for the TC ("[TC-conjunction-new-thing] matches **/a.ts")
  ✗ src/utils/conjunction/zz.test.ts TC-conjunction-new-thing: a skip/todo/fixme test does not count as a test for the TC ("new thing [TC-conjunction-new-thing] does it")
  ✗ src/utils/conjunction/zz.test.ts TC-conjunction-new-thing: a skip/todo/fixme test does not count as a test for the TC ("[TC-conjunction-new-thing] a")
  ✗ src/utils/conjunction/zz.test.ts TC-conjunction-new-thing: a skip/todo/fixme test does not count as a test for the TC ("suite [TC-conjunction-new-thing] inside")
== inputs that used to be false positives (page.route('**/api/*'), /api/* in a comment)
check:tc passed: 4 TCs, 35 unit tests and 2 e2e tests linked to a TC
== an ID written only in a comment
  ✗ docs/conjunction/qa.md:17 TC-conjunction-new-thing: Verify lists unit but no unit test has this ID
```

At this point the remaining limits were written down as two (an empty-body test, and a conditional `test.skip()` inside a Playwright test body). The fourth review showed that list was too short.

TC row detection was narrowed to catch only "a row that fell out of a TC table" and "a header typo". Other tables with a sound header (a change log, for example) are left alone.

## The fourth review

The commit that changed the approach also had problems in review. This time it was not a hole in a regex but how far "ask the runner" really holds.

| Finding | Reproduction | Handling |
| --- | --- | --- |
| A skip inside a Playwright hook, or a describe-level conditional skip, passes | In the listing (`--list`) it shows as a normal test. With chromium as the only project, skipping on `browserName === 'chromium'` still exits 0 | The docs now say a PR cannot catch this. Nightly compares again using the report of a real e2e run (`--e2e-report`) |
| The stale unit report check only looked for "a newer test file" | Deleting a test file, editing non-test source, changing `vitest.config.ts`, and a report from a failed run all passed | mtime of every input file, comparison of the file list on disk and in the report, and the report's `success` |
| `test.fail` was accepted as a TC's test | A body of nothing but `expect(1).toBe(2)` passed | Not accepted in a run-result report. It is not visible in a listing. Vitest's `it.fails` has no marker in the report and is listed as a limit |
| It failed in a repo with no e2e specs | Playwright exits 1 with "No tests found" | Treated as an empty listing. A TC that needs e2e is caught by the comparison |
| One `console.log` at the top of a spec broke JSON parsing | It mixed into stdout | The JSON goes to a file |
| The first-CI-run failure rate did not match its definition | Re-run runs dropped out entirely, a push to a PR opened before the window counted as a first run, cancelled runs sat in the denominator as successes, the same branch name in forks was merged | Redefined as "for each PR opened that week, the first run that ran to completion after it opened". The definition, and which parts are estimates, are in `docs/operating.md` |
| The weekly CLI swallowed errors and anything past 100 items | It posted an empty table with exit 0 on a 403, created a new issue every week once issues passed 100, and never read page 2 | Only a 404 counts as 0. Everything else fails. Pages are read through, and it fails on hitting the API cap (1,000 runs) |

After the fixes the same inputs were fed back in.

```
== hook skip, describe-level conditional skip and test.fail added, list mode (PR)
check:tc passed: 5 TCs, 35 unit tests and 5 e2e tests linked to a TC
== the same repo, real run results (nightly)
  ✗ docs/conjunction/qa.md:17 TC-conjunction-new-thing: Verify lists e2e but no e2e test has this ID
  ✗ e2e/zz.spec.ts:11 TC-conjunction-new-thing: a test that does not run (skip/todo/fixme/fail) does not count as a test for the TC ("[TC-conjunction-new-thing] @smoke expected fail")
  ✗ e2e/zz.spec.ts:5 TC-conjunction-new-thing: a test that does not run (skip/todo/fixme/fail) does not count as a test for the TC ("cond [TC-conjunction-new-thing] @smoke describe-scope skip")
  ✗ e2e/zz.spec.ts:9 TC-conjunction-new-thing: a test that does not run (skip/todo/fixme/fail) does not count as a test for the TC ("hooked [TC-conjunction-new-thing] @smoke hook skipped")
== a test file deleted
  ✗ src/utils/conjunction/dcaRange.test.ts, listed in reports/unit.json, is not on disk. Run npm run test again
== non-test source edited
  ✗ src/utils/conjunction/dcaRange.ts is newer than reports/unit.json. Run npm run test again
== vitest include narrowed, then re-run
  ✗ src/components/conjunction/ConjunctionSearch.test.tsx is not in reports/unit.json. The runner did not run this file (check the vitest include/exclude)
== a failing test added, then only check:tc run
  ✗ reports/unit.json is the report of a failed run. Make the unit tests pass, then run again
== no e2e specs, every TC is unit
check:tc passed: 4 TCs, 35 unit tests and 0 e2e tests linked to a TC
```

The first block is the current limit of this harness. A skip decided at run time passes the PR and shows up at the next nightly.

The weekly CLI was checked with a fake `gh`: exit 1 when the actions API returns 403, a request for page 2 after a full page of 100, and finding "Weekly metrics" on page 2 of the issues and posting there. The rewritten CLI has not been run against real GitHub records (lookups were blocked in the working environment). So the part that reads `head.repo` from a PR response is not confirmed against a real response. Neither is how a re-run arrives in `run_attempt`, nor the `head_repository` value for a fork.

The fifth review (of this fix commit) found no Critical and 4 Warnings. In the real order of CI and nightly it found neither a silent pass nor a false positive. What it found were paths that only exist when `check:tc` is run on its own.

- With the path missing after `--e2e-report`, it silently ran in list mode. It now exits 2. The sixth review pointed out that the `--e2e-report=path` form and a typo (`--e2e-reprot`) still passed, so it was changed to `parseArgs`, which rejects every unknown argument.
- Deleting non-test source passed with a stale report. Directory mtime is now checked too. The cost: an editor swap file or `.DS_Store` appearing and disappearing also fails with "report is stale". Running `npm run test` again clears it, and CI is not affected.
- A path in `unitInputs` that does not exist was ignored. It now fails.
- A run list that hit the API cap of 1,000 was cut silently. It now fails.

Left unfixed: the e2e run report has no freshness check. Passing in a report from a partial `--grep` run makes the remaining TCs fail with "no test" (the current workflows do not use it that way).

## Scope adjustment

At first three agent prompts were included (writing TCs, implementing, verifying). A flow where one agent implements and another reviews is what a separate harness already does, and what was included here was a draft with no eval and no measurement. They were removed.

What was added instead keeps running on the repo side: weekly metrics (`weekly.yml`, `scripts/weeklyMetrics.mjs`) and the procedure for fixing gates from those numbers (`docs/operating.md`). The aggregation functions are covered by unit tests and mutation, and the CLI was confirmed as far as reading a real repo's records and producing a table. The path that posts to an issue, and the workflow, were not run.

## What each stage saw

| Stage | Kind of problem caught | What it missed |
| --- | --- | --- |
| typecheck, unit | Wrong API usage, wrong assertions | Problems that only appear in a browser or a build |
| build, e2e | SSR bundle, StrictMode, Service Worker | What the tests fail to verify |
| mutation | Tests that verify nothing | Design holes in the gate scripts, mismatches between docs and code |
| Separate review | Gate bypass paths, overstated docs, configuration mistakes | Whether it really runs in Actions |
| Re-review of the fixes (twice) | Holes opened by the fixes, overstated descriptions of the fixes. Both times | Same |

## Review comments not acted on

- Comparing against the runner's JSON output: put off at first as too large, then done after the third review. An empty-body test is not blocked this way either.
- Pinning Actions to a SHA and adding Dependabot: not done.
- Accessibility (`aria-invalid` only on the input with the error, keeping a single status region) and restricting number input formats (`0x10` and `1e3` are accepted): not done.

## Still unknown

- The 6 GitHub Actions workflows have never run. The real names of the required checks also have to be confirmed after a first run.
- The code that addressed the fifth review's findings has not been reviewed again.
- A Playwright skip decided at run time passes the PR. The nightly re-comparison was confirmed locally with the same command, and has not been run in Actions.
