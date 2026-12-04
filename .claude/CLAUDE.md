# CLAUDE.md

A short map. This repo is a set of gates to drop into an existing frontend repo. It contains no app code.

## Layout

| Path | What goes there |
| --- | --- |
| `scripts/` | The gates. Pure functions (`tcCoverage.mjs`, `metrics.mjs`) and the CLIs that call them. Tests sit next to them as `*.test.mjs` |
| `templates/` | Files copied as-is to the root of the adopting repo: workflows, example config, an example `qa.md` |
| `.github/workflows/ci.yml` | This repo's own CI. The workflows under `templates/.github/` do not run here |
| `docs/` | `adopting.md` (how to add it), `operating.md` (running it), `worklog.md` (how it was built), `images/` (README images) |
| `playground/` | Not tracked. A local-only demo app with the harness installed by following `docs/adopting.md` |

## Before you finish

- Make `npm test` pass. If it fails, fix the cause instead of deleting the test.
- If you changed `scripts/` or `templates/`, copy them into `playground/` again and check that `npm run gates` runs there. The copy commands are in `docs/adopting.md`.
- If you changed what a gate accepts or rejects, create a violation on purpose and confirm it fails.

## Rules

- Everything tracked in git is written in English: docs, comments, script messages, commit messages.
- Scripts use only Node built-in modules. Do not add dependencies to the adopting repo.
- Scripts treat `process.cwd()` as the repo root. Take paths from `tc.config.json` and do not add hardcoded ones.
- Files in `templates/` must work from where they are copied to. They must not rely on paths inside this repo.
- If the adoption steps change, update `docs/adopting.md` and "Usage" in the README together. "Usage" repeats the copy commands from `docs/adopting.md`.
