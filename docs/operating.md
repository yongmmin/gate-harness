# Operating: how to keep fixing the gates

Gates are not installed once and left alone. You cannot know in advance which stage is weak, so you measure and fix.
This document says what runs when, and what people do with the results.

## What runs when

| When | Workflow | What it does | Where the result goes |
| --- | --- | --- | --- |
| Every PR | `ci.yml` | typecheck, lint, deps, unit, TC coverage, build | Required checks. Red means no merge |
| Every PR | mutation in `ci.yml` | Mutation on changed source | Job summary. Blocks nothing |
| Every PR | `verify.yml` | Every e2e test, on the mock app | One check. Blocks nothing |
| Every PR | `risk.yml` | Grades the PR from changed paths and size | A `risk:low`, `risk:medium` or `risk:high` label. Blocks nothing |
| Every PR | `aiReview.yml` | Claude reviews intent, design, tests and lines, with the risk grade and `REVIEW.md` | One comment: the risk grade and its reasons on top, then a 🟢🟠🔴 signal line and at most three findings. Blocks nothing |
| After deploy | `postDeploy.yml` | Full e2e against the deployed server | The run result. The basis for promotion |
| Every night | `nightly.yml` | Full mutation, the same tests 5 times (flaky detection), TC comparison against real e2e results | A "Nightly failed" issue on failure |
| Every Monday | `weekly.yml` | Aggregates the last 7 days of records | A comment on the "Weekly metrics" issue |

That comment replaces itself on every push, and both its parts link to `docs/review-signals.md` in the adopting repo ([templates/docs/review-signals.md](../templates/docs/review-signals.md) here). That page says how each part is made and what the author and reviewer do with a risk grade, 🔴, 🟠 and "For the human reviewer".

## What the weekly metrics measure

They measure how much of what each stage should have caught leaked to the next stage.

| Metric | If it is high, suspect |
| --- | --- |
| First CI run failure rate of PRs opened that week | People push without running `npm run gates` locally. Or local and CI environments differ |
| `leak:stage` count | There is a kind of problem the PR gates miss. A gap between the mock and the real API is a common cause |
| `leak:prod` count | The post-deploy e2e does not cover that scenario |
| verify runs that hit the timeout | The scope (5 TCs per PR) is too large, or the mock app is slow to start |
| Failed nights | A flaky test appeared, or the mutation score dropped below the floor |
| PR lead time, changes requested | The overall metrics for whether the gates are saving people time |
| Merged PRs by risk label | Almost everything is `risk:high`: `sensitive` in `tc.config.json` is too wide, and the grade stops telling PRs apart. Almost nothing is: check that the paths that matter are listed |

Definitions to know before reading the numbers:

- First CI run: for each PR opened that week, the one `ci.yml` run that first ran to completion (success, failure, timed_out) after it opened. A push to a PR opened earlier is not counted. A run cancelled by a new push is skipped.
- A re-run leaves no record of its first attempt in the API, so it counts as a failure. If a successful run was re-run on purpose, it is overcounted. It is an estimate, not a fact.
- The denominator for verify and nightly is only the runs that reached a verdict. Cancelled or skipped runs (draft PRs and so on) are left out.
- The window is 7 days aligned to UTC midnight. Even if the schedule runs late, no day overlaps or goes missing between weeks.
- If the API returns an error, the script fails and posts no comment. Only a workflow file that does not exist yet (404) counts as 0. This keeps an empty table apart from "could not read".

What is not measured: the number of tests, coverage, a rising mutation score. An agent can raise those numbers easily, so an improvement means nothing. The mutation score is used only as a floor.

`leak:stage` and `leak:prod` are labels a person adds. Put them on the PR that fixes a bug that leaked to the next stage, and fill in the Leak note in the PR template (where it was found, which PR caused it and its risk label, where it should have been caught, which gate to fix). Without that one line, the metrics know the count and not the cause.

When the answer to "should have been caught at" is review, and no tool can check it, the fix PR adds a rule to `REVIEW.md` with the fix PR as its `from`. From then on the AI review checks every PR against it. If a tool can check it, fix the tool instead.

### What these metrics cannot tell you

In a small team a week's counts are single digits. A ratio swings widely on one or two cases, so the table always shows the numerator and denominator. The team, the model and the codebase all change over the same period, so "it went down because of this gate" is never proven. What you can learn is "is it better than before adoption" and "which stage is weak". That is why you measure the 2 weeks before adoption first (`node scripts/weeklyMetrics.mjs --days 14`).

## What to do every week

1. **Collect.** The new comment on "Weekly metrics", that week's Leak notes, nightly issues, and points that kept coming up in review.
2. **Pick one.** The single problem that repeated most. Fixing several at once leaves you unable to tell which fix worked.
3. **Fix or wait.** If the evidence is one or two cases, do not fix it; collect another week.
4. **Confirm.** Check that the fixed gate really blocks the problem: recreate the problem on purpose and watch it fail.

Priority when fixing: a rule in a checking tool beats a rule written as a sentence. "This folder does not import from that folder" is more reliable in `.dependency-cruiser.cjs` than in a document.

## Adding a gate or promoting one

A new check starts as advisory. The conditions for promoting it to blocking:

- It ran for 2 weeks or more, false positives (a sound change that was blocked) were counted, and the team can accept the number.
- All blocking gates together finish within 10 minutes.
- The failure message alone tells you what to fix.
- You looked for bypass paths yourself. In this harness, `check:tc` had a bypass path found in each of three reviews ([worklog](worklog.md)).

What to touch when adding one:

1. Add an npm script to `package.json`, so local and CI call the same command.
2. If it should run locally too, add it to the `gates` script.
3. Add it to `.github/workflows/frontendGates.yml` as a step or a job. If advisory, `continue-on-error: true`.
4. When promoting to blocking, add the job name to the required checks in branch protection. Workflow files alone do not block a merge.
5. Create a violation on purpose and confirm it fails, and put unit tests and mutation on the gate script itself.

## Candidates for later

Add these when the metrics give a reason. The order is not fixed.

| Candidate | The signal that justifies it |
| --- | --- |
| Generate types from OpenAPI and check mock responses against them | The cause of `leak:stage` keeps being "the mock and the real API differ" |
| Mutation as blocking | The surviving-mutant summary keeps finding real gaps, and false positives from equivalent mutants are few |
| Run only the e2e tests of the TCs a PR touched (an earlier `changedTcIds.mjs` did this, see git history) | `verify.yml` takes longer than about 5 minutes |
| A nightly check for overlapping or contradictory TCs | `qa.md` has grown and the same behaviour has TCs under several IDs. It takes reading for meaning, so it needs an agent |
| Linking production errors to issues | `leak:prod` is only ever found through user reports |
| Auto-merge `risk:low` PRs once CI passes (GitHub's own auto-merge, so required checks still apply) | Several weeks of Leak notes where no leak was caused by a `risk:low` PR, and people already approve `risk:low` PRs without reading them |

## What this harness does not cover

Writing code. This harness covers the checks that apply the same way to every change entering the repo, whoever wrote it and however, and the cycle for improving those checks. The AI review on a PR (`aiReview.yml`) is the one exception that reads for meaning, and it stays advisory because its answer can differ from run to run. Review covers what you have to read to know; gates cover what must give the same answer every time.
