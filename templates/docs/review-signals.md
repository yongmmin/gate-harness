# Review signals on a PR

`aiReview.yml` posts one comment on every PR and replaces it on each push. It blocks nothing. It has two parts that answer different questions:

| Part | Heading | Written by | Answers |
| --- | --- | --- | --- |
| Risk, on top | `### Risk: high` | `scripts/prRisk.mjs`, no AI. `risk.yml` puts the same grade on the PR as a label | How closely must a person read this PR? |
| AI review, below | `### AI review` | Claude | What is wrong with this PR? |

If the AI review fails, the risk part is still posted with a link to the workflow log.

## Risk

The grade comes from the changed paths and the number of changed lines only, so the same diff always gets the same grade (`scripts/risk.mjs`).

- **high**: a changed file matches `risk.sensitive` in `tc.config.json` (auth, payments, CI, dependencies, the gates themselves).
- **low**: every changed file matches `risk.low` (docs, tests, styles, images).
- **medium**: anything else, meaning behaviour or config changed.
- More than `risk.maxLines` changed lines moves low or medium up one grade. A large diff is hard to read whatever it touches.
- A moved file counts under both its old and new path.

What to do:

| Grade | The human reviewer |
| --- | --- |
| high | Reads the intent and design, and answers "For the human reviewer" in the AI review. A `CODEOWNERS` owner approves |
| medium | Reviews as usual |
| low | Skims |

The grade is never edited on a PR. If grades keep coming out wrong, change the globs in `tc.config.json`. Check the weekly metrics first: one surprising PR is not a reason to change them.

## AI review

Claude reads the PR description, the diff, the files around it and the team's rules in `REVIEW.md`, and skips what CI already checks. Its answer can differ from run to run, so it only advises.

```
### AI review
Intent 🟢 · Design 🟠 · Tests 🟢
Claude · advisory, blocks nothing · how to read this · review rules

- 🔴 `src/utils/order/filter.ts:42` → [R-order-date-inclusive] end date compared with <, drops the last day; use <=
- 🟠 `src/utils/orbit/camera.ts:10` → copy of the vector helpers in vector.ts; import them instead

**For the human reviewer**
- ...
```

- The signal line rates intent (does the diff do what the PR says, and only that), design and tests. 🔴 do not merge as it is, 🟠 worth fixing, 🟢 nothing found.
- Each finding is a file and line, then what is wrong and how to fix it. 🔴 is a bug, data loss or a security problem. 🟠 is anything else worth fixing. The evidence is folded under it.
- A finding that starts with a rule ID, such as `[R-order-date-inclusive]`, applies that rule from `REVIEW.md`.
- "For the human reviewer" appears on `risk:high` PRs only: where the risk really is, and the decisions only a person can make.

What to do:

| Mark | The PR author |
| --- | --- |
| 🔴 | Fixes it and pushes. If the finding is wrong, replies on the PR saying why, then merges |
| 🟠 | Decides. Leaving it is fine |
| For the human reviewer | The reviewer decides and writes the decision on the PR |

When a bug later escapes and the fix PR's Leak note says review should have caught it, that fix PR adds a rule to `REVIEW.md`. Every later PR is then reviewed against it. If a tool can check the rule, change the tool instead.
