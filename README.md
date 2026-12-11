# gate-harness

**Quality gates for repos where AI agents write the code.** A set of scripts and GitHub Actions workflows you copy into an existing frontend repo. A row in your QA sheet (`qa.md`) cannot merge without a test that actually runs.

<p align="center">
  <img src="docs/images/flow.png" width="640" alt="What runs from local development to production. On a PR, ci (static, test, build) blocks the merge, while the risk label, mutation, verify and the AI review only report. ci runs again after the merge. postDeploy runs the full e2e on stage. Nightly and weekly runs happen on a schedule.">
</p>

## What a blocked PR looks like

A TC in `qa.md` says its `Verify` is `unit`, but its tests are only there in skipped form. `npm run check:tc` exits with 1, and the PR cannot merge:

```
check:tc failed (3)

  ✗ docs/conjunction/qa.md:17 TC-conjunction-new-thing: Verify lists unit but no unit test has this ID
  ✗ src/utils/conjunction/zz.test.ts TC-conjunction-new-thing: a test that does not run (skip/todo/fixme/fail) does not count as a test for the TC ("[TC-conjunction-new-thing] matches **/a.ts")
  ✗ src/utils/conjunction/zz.test.ts TC-conjunction-new-thing: a test that does not run (skip/todo/fixme/fail) does not count as a test for the TC ("suite [TC-conjunction-new-thing] inside")
```

The second line is an `it.skip.each`, the third a test inside `describe.skip`. Tests are judged from what the runner actually ran, not from the source text.

## Why

Built for teams where AI coding agents write code faster than people can check it. When that happens the bottleneck moves to QA, and tests written by an agent pass easily. The harness makes three decisions for that situation.

1. **One source of truth: `qa.md`.** Every test case (TC) has a fixed ID and a verification method (`Verify`). Unit tests, e2e tests and agent verification all point at the same TC.
2. **Tests ship inside the feature PR.** If the kind of test a TC calls for is missing, CI fails. Nothing is filled in after the merge.
3. **The tests are tested too.** Mutation testing breaks the code on purpose to find tests that pass while verifying nothing.

It covers the gates that run on every PR, the checks that run every night, the metrics that pile up every week, and the routine for fixing the gates from those results.

It does not cover writing code. On a PR, an AI agent (Claude) reviews the diff and leaves comments (`aiReview.yml`), but that review blocks nothing. The gates own the checks that apply the same way to every change entering the repo, whoever wrote it and however. Review covers what you have to read to know; gates cover what must give the same answer every time.

## Usage

Run this at the root of the repo you are adding it to. `HARNESS` is where you cloned this repo.

```bash
HARNESS=../gate-harness
mkdir -p scripts
cp "$HARNESS"/scripts/{checkTcCoverage,tcCoverage,mutationSummary,metrics,weeklyMetrics,risk,prRisk}.mjs scripts/
cp -Rn "$HARNESS"/templates/. .
```

Then line up the npm scripts the workflows call, adjust a few settings to your repo's layout, and set up branch protection, because workflow files alone do not block a merge. The full steps are in [docs/adopting.md](docs/adopting.md).

What the adopting repo needs: Node 24, npm, Vitest, Playwright, `main` as the default branch, and one repository secret for the AI review (`ANTHROPIC_API_KEY` or `CLAUDE_CODE_OAUTH_TOKEN`). Jest is not supported.

To work on this repo itself:

```bash
npm ci
npm test                # unit tests of the gate scripts
npm run test:mutation   # mutation tests of the scripts
```

This repo contains no app code, only the gates (`scripts/`) and the files to copy into the adopting repo (`templates/`).

The examples and numbers in this README come from the demo app used during development: one Next.js screen that lists satellite conjunctions with a DCA (distance of closest approach) range filter, all on fake data. That app is only a local sandbox (`playground/`) and is not in the repo.

## Contents

- [The path a change takes](#the-path-a-change-takes)
- [From TC to test](#from-tc-to-test)
- [Gates](#gates)
- [What runs nightly and weekly](#what-runs-nightly-and-weekly)
- [Advisory checks on a PR](#advisory-checks-on-a-pr)
- [The mock app](#the-mock-app)
- [What mutation testing actually found](#what-mutation-testing-actually-found)
- [Layout](#layout)
- [What was verified and what was not](#what-was-verified-and-what-was-not)

## The path a change takes

```mermaid
flowchart LR
  TC["TC<br/>docs/**/qa.md"] --> IMPL["Implement<br/>npm run gates"]
  IMPL --> PR["PR<br/>ci.yml · verify.yml · aiReview.yml"]
  PR --> MERGE["Merge<br/>reviewer approval"]
  MERGE --> DEPLOY["Deploy<br/>postDeploy.yml"]
  DEPLOY --> PROD["Production"]
  PR -. fail .-> IMPL
  DEPLOY -. fail .-> IMPL
  NIGHTLY["Nightly<br/>nightly.yml"] -. issue .-> IMPL
  WEEKLY["Weekly<br/>weekly.yml"] -. "pick one gate to fix" .-> PR
```

Fast, cheap checks come first. Slow, expensive ones come later.

| Stage | What it catches | If it is missed |
| --- | --- | --- |
| TC | Misread requirements, missing cases | Code and tests pass together against the wrong standard |
| Implement (local gates) | Types, lint, import rules, logic regressions, TCs with no test | The same failure shows up in the PR a few minutes later |
| PR | The same checks in a clean environment, plus the build, tests that verify nothing, and every e2e test (mock) | It lands on the default branch and the PR that caused it gets hard to find |
| Deploy | Real API integration, environment differences, regressions across features | Users find it first |
| Nightly | The full mutation run that does not fit the PR budget, flaky tests | The tests rot little by little |
| Weekly | Which stage leaks problems to the next one | A weak gate stays weak |

## From TC to test

One row of the demo app's `docs/conjunction/qa.md`:

| TC ID | Test Steps | Expected Result | Verify |
| --- | --- | --- | --- |
| `TC-conjunction-search-dca-range` | Enter DCA min 0.5, max 5 → Search | The list is requested again for that range. **Boundaries included** | `unit, e2e` |

That ID goes into the test title as written.

```ts
// src/utils/conjunction/dcaRange.test.ts
it('[TC-conjunction-search-dca-range] accepts min equal to max because bounds are inclusive', () => {
  expect(parseDcaRange('5', '5')).toEqual({ ok: true, range: { minKm: 5, maxKm: 5 } });
});

// e2e/conjunction.spec.ts
test('[TC-conjunction-search-dca-range] the DCA filter narrows the list to the range', async ({ page }) => {
  await page.getByLabel('DCA min (km)').fill('0.5');
  // ...
});
```

`npm run check:tc` (`scripts/checkTcCoverage.mjs`) compares the two. For the test side it does not read source text; it asks the runner. For unit tests it reads the Vitest JSON report left by `npm run test` (the tests that actually ran, with their status), and for e2e it reads `playwright test --list` (the collected tests).

Adding a TC whose `Verify` is `unit`, with its tests only in skipped form, gives the output in [What a blocked PR looks like](#what-a-blocked-pr-looks-like).

### Verify values

| Value | Who checks | What is required |
| --- | --- | --- |
| `unit` | Vitest | A test with this ID in `src/**/*.test.ts(x)` |
| `e2e` | Playwright | A test with this ID in `e2e/*.spec.ts` |
| `smoke` | Playwright | An e2e test with `@smoke` in its title. Runs separately with `npm run test:smoke` |
| `agent` | A verification agent | No test. For screens that are hard to script (3D and the like) |
| `manual (reason)` | A person | No test. Fails without a reason |

What else it blocks:

- The same ID appearing twice, a malformed ID, an unknown `Verify` value, a TC table with no `Verify` column
- Counting a test that does not run as a TC's test. Unit tests are judged from run results, so `it.skip`, `it.todo`, `describe.skip`, `it.skip.each` and a skip inside a loop are all caught. On a PR, e2e is judged from the listing alone, so only skips fixed at declaration time are caught (`test.skip('title', …)`, `test.fixme`, `test.describe.skip`, a file-level `test.skip(true)`). An ID in a comment or a string is not collected by the runner as a test, so it does not count
- An ID in a test title that is not in `qa.md`
- A TC row that fell out of its table because of a blank line inside the table or a missing leading `|`, and header typos such as `TC-ID`. These fail instead of being dropped silently
- A `qa.md` from which no TC could be read
- A unit report that does not match the current source (this applies when you run `check:tc` on its own locally; it also trips when a file appears and disappears in an input directory with no content change, and running `npm run test` again clears it): older than the source, tests or `vitest.config.ts`; a file list that differs from the test files on disk (a deleted file, a file dropped by `include`/`exclude`); the report of a failed run

What a PR misses and nightly catches:

- Playwright skips decided at run time: `test.skip()` in a hook, a describe-level condition callback `test.skip(({ browserName }) => …)`, `test.skip()` inside a test body. And `test.fail`. In the listing these look like normal tests. Nightly runs e2e for real and then repeats the same comparison against that run's report (`checkTcCoverage.mjs --e2e-report`). This is a trade-off chosen to avoid a required check that launches a browser on every PR, and it means these show up as much as a day late

What nothing catches:

- A test with an empty body, a test with no assertion, Vitest's `it.fails`. The runner reports them as passing. Mutation testing is responsible for these
- Problems that take reading for meaning, such as two TCs with different IDs for the same behaviour, or TCs that contradict each other

The first version read source with regexes. Every review found another bypass, and each fixed regex opened a new hole or a new false positive, so it was replaced with a comparison against runner reports. The history is in [docs/worklog.md](docs/worklog.md).

## Gates

`npm run gates` is what runs locally, and CI calls the same npm scripts split into jobs. For an agent, one rule is enough: "run `npm run gates` before you finish". When you add a step to `gates`, add it to `frontendGates.yml` as well.

| Gate | Command | What it catches | In CI |
| --- | --- | --- | --- |
| Typecheck | `npm run typecheck` | Type errors. Mock responses are checked against the app's types too | blocking |
| Lint | `npm run lint` | `console.log`, unused variables, React hooks rules | blocking |
| Deps | `npm run lint:deps` | Layer violations, imports across routes, barrels, cycles | blocking |
| Unit test | `npm run test` | Logic regressions | blocking |
| TC coverage | `npm run check:tc` | TCs with no test, IDs that are not in `qa.md` | blocking |
| Build | `npm run build` | Build failures | blocking |
| Mutation | `npm run test:mutation` | Tests that pass while verifying nothing | advisory. On a PR, only changed source and the source next to changed tests. Surviving mutants go to the job summary |
| e2e | `verify.yml` | UI behaviour of every TC with an e2e test, against the mock app | advisory |
| AI review | `aiReview.yml` | What takes reading: tests that do not check what their TC says, missed edge cases, mocks that drifted from the real API | advisory. Comments on the PR |
| Full e2e | `postDeploy.yml` | Every scenario against the deployed server | The basis for promotion. Wiring it to your deploy system is up to you |

Why CI runs it all again after it passed locally: local checks can be skipped before pushing, a run can depend on uncommitted files, and you need the result of merging with what has landed on the default branch in the meantime. This harness installs no git hooks.

## What runs nightly and weekly

| When | Workflow | What it does | Result |
| --- | --- | --- | --- |
| Every night | `nightly.yml` | Full mutation (80% floor), flaky test detection by running unit tests 5 times and e2e 5 times, and the TC comparison again against real e2e results | A "Nightly failed" issue on failure |
| Every Monday | `weekly.yml` | Aggregates the last 7 days of PRs and workflow runs | A comment on the "Weekly metrics" issue |

The weekly metrics count, per stage, how often something that should have been caught there leaked to the next stage: the first-CI-run failure rate of PRs opened that week, fix PRs labelled `leak:stage` or `leak:prod`, verify runs that hit the timeout, failed nights, PR lead time and the number of changes requested. There is no separate measurement tool. The script reads the records GitHub already keeps through `gh api` (`scripts/weeklyMetrics.mjs`). The only things a person records by hand are the leak labels and one Leak note line in the PR template.

The number of tests, coverage and a rising mutation score are not measured. What to do with the numbers each week, the conditions for promoting an advisory check to blocking, and the gates worth adding next are in [docs/operating.md](docs/operating.md).

## Advisory checks on a PR

`verify.yml` runs the whole e2e suite against the mock app on every PR, so a change that breaks a TC it did not touch shows up before merge, not the next night.

`risk.yml` labels every PR `risk:low`, `risk:medium` or `risk:high` from its changed paths and size alone, so the same diff always gets the same grade. The globs are the `risk` section of `tc.config.json`: a `sensitive` path (auth, payments, CI, dependencies, the gates themselves) makes it high, only docs, tests or styles make it low, anything else is medium, and a diff over `maxLines` moves up one grade. The grade says where a person should spend their reading time; it blocks nothing.

`aiReview.yml` runs at the same time. Claude reads the PR description and diff with `anthropics/claude-code-action`, skips what the gates already catch, and reviews in order: intent (does the diff do what the PR says, and only that), design, tests against their TCs, then lines. It reads the repo's `CLAUDE.md` or `AGENTS.md` before judging design, and it is given the risk grade and the team's rules in `REVIEW.md`, read from the base branch so a PR cannot rewrite the rules it is judged by. It posts one comment, replaced on each push. On top is the risk grade with its reasons, printed by the workflow as the script gave it, not by Claude. Below is the review, about ten visible lines: a 🟢🟠🔴 line for intent, design and tests, at most three findings written as `` 🟠 `path:line` → what is wrong; how to fix it `` with the evidence folded away, and, for a high-risk PR, where the risk really is and the decisions only a person can make. It writes in the language of the PR description. Its answer can differ from run to run, so it stays advisory. Both parts link to `docs/review-signals.md`, copied into the adopting repo, which says how each is made and what to do with it.

### Rules live in the checking tool, not in documents

A rule written as a sentence gets broken by people and agents alike. For import rules, `.dependency-cruiser.cjs` is the source of truth. `REVIEW.md` holds only what a tool cannot check, such as "a date range includes both boundary days", and the AI review cites those rules by ID. `templates/.dependency-cruiser.cjs` is an example that assumes a `src/app`, `components`, `hooks`, `utils` layout, so rewrite it to fit your repo.

| Rule | What it says |
| --- | --- |
| `no-circular` | No circular imports |
| `no-barrels` | No importing through `index.ts` |
| `utils-are-pure` | `src/utils` does not import React, state or UI |
| `state-does-not-import-ui` | `src/hooks`, `store`, `types` and `constants` do not import `src/components` |
| `no-cross-route-imports` | `src/app/{route}` does not import another route's folder |
| `shared-does-not-import-routes` | Shared code such as `src/components` does not import `src/app` |
| `src-does-not-import-test` | Only the single mock entry point and test files import `test/` |
| `e2e-is-black-box` | `e2e/` does not import `src`. That is what lets the same specs run against a deployed server |

```
error utils-are-pure: src/utils/conjunction/bad.ts → src/components/conjunction/ConjunctionSearch.tsx
x 1 dependency violations (1 errors, 0 warnings).
```

## The mock app

This is not part of the harness. The adopting repo has to provide it. `verify.yml` and the nightly e2e assume an app that starts without a backend. What follows is how the demo app did it.

`npm run dev:mock` turns on the MSW handlers the unit tests use (`test/msw/handlers/`) as a browser Service Worker. The app starts on fixture data with no backend and no account, so an agent can click through it while writing e2e tests, and the PR e2e runs against it.

The same e2e specs run against both the mock app and a deployed server (switched with `E2E_BASE_URL`). So assertions are written not to depend on the data, such as "every visible row is within the range", and assertions that only hold for the fixture data are applied only under the mock.

A build with the mock turned off contains neither MSW nor the fixture data. `next.config.ts` swaps the mock entry module for an empty replacement at build time (confirmed by searching the build output for fixture strings). The file `public/mockServiceWorker.js` is a static file and does ship. The alias is Turbopack configuration, so `next build --webpack` is not supported (the build fails).

The limit of a mock is plain. If the mock response differs from the real API, every PR check passes. The full post-deploy e2e catches that difference. No single gate catches everything.

## What mutation testing actually found

The first `npm run test:mutation` after writing the tests for the demo app and the scripts scored 92.31%, and these surviving mutants were real gaps.

| Surviving mutant | Meaning | Action |
| --- | --- | --- |
| `body.every(isConjunction)` → `body.some(...)` | No test checked that a response with invalid rows mixed in is rejected | Added a test with valid and invalid rows mixed |
| `input.trim()` → `input` | The regression where whitespace-only input becomes 0 instead of an open bound would go unnoticed | Added a whitespace input test |
| `headers: { Accept: ... }` → `{}` | Nobody checked the request headers | Added header and abort tests |
| `split(/\r?\n/)` → `split(/\r\n/)` | The script tests only used CRLF input | Added an LF input test |

Right after those additions the score was 98.22%, and later, once the scripts had grown, 96.80% (605 of 625 mutants killed, 19 survived, 1 with no coverage). Most of what remains are equivalent mutants, such as a condition around `null > 5`, which is false either way, so removing it changes nothing. That is why 100% is not a goal and the score is not used as a performance metric. An agent can raise a number easily. The way to use it is "read the surviving mutants and decide whether each is a real gap", and `scripts/mutationSummary.mjs` writes that list to the CI job summary. The score is used only as an 80% floor in nightly.

## Layout

```
scripts/                   The gates. Copied to scripts/ in the adopting repo
  checkTcCoverage.mjs      Compares qa.md with the tests the runner reports (CLI)
  tcCoverage.mjs           The pure functions behind it
  mutationSummary.mjs      Surviving mutant summary, score floor
  metrics.mjs              Pure functions for the weekly metrics
  risk.mjs                 Pure functions for a PR's risk grade
  prRisk.mjs               Grades the branch's diff → JSON (CLI)
  weeklyMetrics.mjs        Reads GitHub records, prints the weekly metrics, posts to an issue
  *.test.mjs               The scripts' own unit tests. Not copied
templates/                 Copied as-is to the root of the adopting repo
  .github/
    workflows/
      ci.yml               PR gates. Only calls frontendGates.yml
      frontendGates.yml    The gates themselves (reusable workflow)
      verify.yml           every e2e test on the mock app (advisory)
      risk.yml             risk:low / medium / high label from paths and size (advisory)
      aiReview.yml         One PR comment: risk grade, then the AI review (advisory)
      postDeploy.yml       Full e2e after deploy (repository_dispatch)
      nightly.yml          Full mutation + flaky test detection
      weekly.yml           Weekly metrics as an issue comment
    actions/setup/         Node + npm ci
    CODEOWNERS             qa.md and high-risk paths need a named reviewer
    pull_request_template.md
  tc.config.json           The paths check:tc reads, and the risk globs
  REVIEW.md                Review rules only reading can check. Read by aiReview.yml
  .dependency-cruiser.cjs  Example import rules
  stryker.config.json      Example mutation targets
  .gitattributes           Union merge for qa.md
  docs/qa.example.md       Example of the TC table format
  docs/review-signals.md   How to read the risk and AI review parts of the PR comment
docs/
  adopting.md              How to add it to an existing repo
  operating.md             The weekly loop, when to add or promote a gate, candidates for later
  worklog.md               What each stage actually caught while this was built
  images/flow.png          The diagram at the top of this README
  images/flow.svg          Its source. images/render.sh rebuilds the PNG
.github/workflows/ci.yml   This repo's own CI. Runs only the scripts' unit tests
playground/                Not tracked. A local demo app for trying the install
```

The workflows under `templates/.github/` do not run in this repo. There is no app here, so they would all fail if they sat in `.github/`.

## What was verified and what was not

The table below was verified before the split, while the demo app and the scripts lived in one repo.

| Item | Status |
| --- | --- |
| `npm run gates`, `npm run build` | Passed locally (Node 24) |
| 91 unit tests (53 of them for the scripts), 2 e2e tests (mock app, Chromium) | Passed locally |
| `check:tc` and dependency-cruiser blocking violations | Violations created on purpose and seen to fail (output above, [worklog](docs/worklog.md)) |
| No fixture data in a build with the mock off | Confirmed by searching the build output |
| Mutation testing | Run locally. 96.80% |
| Weekly metrics | The aggregation functions are unit tested. The CLI was only checked with a fake `gh` (paging, failing on 403, finding the issue and posting). The version before the rewrite read real GitHub records and produced a table; the current version has not been run against real API responses |
| The 7 workflows under `templates/.github/` | YAML parsing only. They have never run in Actions. The required check names are unconfirmed too |
| e2e against a deployed server in `postDeploy.yml` | Not run. There was no target server |

Verified again after the split:

| Item | Status |
| --- | --- |
| 53 unit tests and mutation tests for the scripts | Passed at the root of this repo. Mutation 96.41% (483 of 501 mutants detected) |
| The copy commands in [docs/adopting.md](docs/adopting.md) | Run as written on the demo app; `gates` (38 unit tests, 4 TCs linked) and `build` passed. e2e was not run again |
| Adding it to an existing repo | Not tried on a real repo that already has tests and CI |

Not built: a gate that generates types from OpenAPI and checks the mocks against them, a nightly check for overlapping or contradictory TCs, a link from production errors to issues. They are listed as candidates in [docs/operating.md](docs/operating.md), each with the signal that would justify it. The flow where an agent implements code is out of scope.

Blocking a merge on TC IDs (`check:tc`) is this project's own design. It was not confirmed as a practice of large teams, and there is no data measuring its effect. Nor is there a measurement showing this setup beats another approach. What was verified is that each gate does block the kind of problem it was meant to. What each stage caught during the build is in [docs/worklog.md](docs/worklog.md).

## Versions checked

Node 24 · Vitest 5.1 · Playwright 1.65 · Stryker 10.1 · dependency-cruiser 18.9 · MSW 3.0 · Next.js 16.5 (demo app)

## License

[MIT](LICENSE)
