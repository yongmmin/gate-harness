# Adopting it in an existing repo

This harness is not installed as a package. You copy the scripts and workflows in, and the repo that receives them owns those files.

This procedure has only been checked by copying into the demo app used for development and seeing `gates` and `build` pass. It has not been tried on a real repo that already has tests and CI. Where it gets stuck, fix this document.

## Prerequisites

| Item | Why |
| --- | --- |
| Node 24, with `.nvmrc` at the root | `actions/setup` installs Node from `.nvmrc` |
| npm, with `package-lock.json` | `actions/setup` runs `npm ci`. For pnpm or yarn, edit `actions/setup/action.yml` |
| Vitest for unit tests | `check:tc` reads Vitest's JSON report. Jest is not supported |
| Playwright installed | `check:tc` calls `playwright test --list`. Having no specs is fine, but the package must be there |
| Default branch `main` | Written into `ci.yml`, `verify.yml`, `risk.yml` and `aiReview.yml`. Change it there if yours differs |
| An app that starts without a backend | `verify.yml` and the nightly e2e start the app through `webServer` in the Playwright config. Without a mock app, leave those two out to begin with |

## Copy

Run this at the root of the repo you are adding it to. `HARNESS` is where you cloned this repo.

```bash
HARNESS=../gate-harness
mkdir -p scripts
cp "$HARNESS"/scripts/{checkTcCoverage,tcCoverage,mutationSummary,metrics,weeklyMetrics,risk,prRisk}.mjs scripts/
cp -Rn "$HARNESS"/templates/. .
```

- The first `cp` overwrites. The seven files in `scripts/` belong to the harness, and you run the same command again to upgrade (an upgrade from a version with `scripts/changedTcIds.mjs` also deletes that file). If you already have a file with one of those names, move it first.
- The `-n` on the second `cp` does not overwrite existing files. Files you already had, such as `CODEOWNERS`, the PR template, `.gitattributes` and `REVIEW.md`, are skipped, so merge their contents by hand. When upgrading, `tc.config.json` is skipped too: copy its `risk` section from the harness by hand.
- `*.test.mjs` is not copied. The scripts' own tests run in this repo.

## npm scripts

The workflows call npm scripts by name. `package.json` needs the names below. Write the commands to fit your repo.

```json
{
  "typecheck": "tsc --noEmit",
  "lint": "eslint .",
  "lint:deps": "depcruise src test e2e scripts",
  "test": "vitest run --reporter=default --reporter=json --outputFile.json=reports/unit.json",
  "check:tc": "node scripts/checkTcCoverage.mjs",
  "gates": "npm run typecheck && npm run lint && npm run lint:deps && npm run test && npm run check:tc",
  "build": "next build",
  "test:mutation": "stryker run",
  "test:e2e": "playwright test",
  "test:smoke": "playwright test --grep @smoke"
}
```

`test` must leave its JSON report at the `unitReport` path in `tc.config.json`. `check:tc` fails if that file is missing or older than the source.

devDependencies needed: `vitest`, `@playwright/test`, `dependency-cruiser`, `@stryker-mutator/core`, `@stryker-mutator/vitest-runner`.

## What to change for your repo

| File | What to change |
| --- | --- |
| `tc.config.json` | The folder that holds `qa.md`, the unit report path, the folders with tests, the e2e folder. Under `risk`: `sensitive` (globs that make a PR `risk:high`, such as auth, payments, CI, dependencies), `low` (globs that alone make a PR `risk:low`, such as docs and tests), `maxLines` (above this many changed lines a PR moves up one grade). Keep `sensitive` in step with `CODEOWNERS` |
| `REVIEW.md` | Replace the example rule with your own, or leave the list empty. Rules come from Leak notes over time |
| `.github/CODEOWNERS` | `@your-github-id` to a real account or team |
| `.github/workflows/frontendGates.yml` | The paths in the mutation job (`src/utils`, `src/hooks`) |
| `stryker.config.json` | The `mutate` targets |
| `.dependency-cruiser.cjs` | All the folder rules. It is an example that assumes a `src/app`, `components`, `hooks`, `utils` layout |
| `.gitignore` | Add `reports/`, `.stryker-tmp/`, `playwright-report/`, `test-results/` |

What is written into the scripts and cannot be changed through config:

- `mutationSummary.mjs` reads `reports/mutation/mutation.json`.
- `check:tc` only treats `*.test.ts`, `*.test.tsx` and `*.test.mjs` as unit test files.

## Write TCs

Create `docs/{domain}/qa.md` in the format of `docs/qa.example.md`. Test titles start with `[TC ID]`. The `Verify` values and what `check:tc` blocks are in the [README](../README.md#verify-values).

Existing tests have no TC ID, so at first only the TCs you write in `qa.md` are compared. Tests without an ID keep running as before and `check:tc` does not object to them.

## GitHub settings

Workflow files alone do not block a merge.

- In the default branch protection, set `gates / static`, `gates / test` and `gates / build` as required checks. Without this, a red CI still merges. A job in a reusable workflow reports as `calling job / job`. Confirm the real names in the PR's check list after the first run.
- Turn on "Require review from Code Owners".
- Wire your deploy system to send a `repository_dispatch` on a successful deploy (`event_type: stage-deployed`, `client_payload.url`, `client_payload.sha`). To block promotion on the e2e result, the deploy system also has to look up that run's conclusion.
- Add one repository secret for `aiReview.yml`: `ANTHROPIC_API_KEY` (an API key) or `CLAUDE_CODE_OAUTH_TOKEN` (made with `claude setup-token`; usage counts against that person's Claude subscription, and the token expires). Set only one. Without either, the AI review fails on every PR, so delete `aiReview.yml` if you do not want it.
- `risk.yml` creates the labels `risk:low`, `risk:medium` and `risk:high` itself on its first run.
- Create the labels `leak:stage` and `leak:prod`. Put them on the PR that fixes a bug that leaked to the next stage, and fill in the Leak note in the PR template.

## Check after adopting

1. `npm run gates` passes.
2. Add a TC row to `qa.md` with `Verify` set to `unit` and add no test. `npm run test && npm run check:tc` must fail with exit code 1.
3. Open a PR, confirm the check names, and set them in branch protection.
4. On that PR, confirm a `risk:` label appeared. Push a change to a `sensitive` path and confirm it turns into `risk:high`.

Day-to-day operation is in [operating.md](operating.md).
