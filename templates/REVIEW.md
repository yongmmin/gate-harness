# Review rules

What this team knows that the code does not show: past incidents, boundaries that are easy to break, checks that must be run by hand.
`aiReview.yml` reads this file from the base branch on every PR and cites a rule's ID when a finding applies it. A PR that edits this file is reviewed against the old version.

Only what takes reading to check belongs here. If a tool can check a rule (an import rule, a type, a test), put it in that tool instead. A sentence gets broken; a check does not.

- One line per rule: `- **R-{area}-{slug}** · path · rule · how to check · from`.
- A rule ID is not a sequence number. Like a TC ID, it is a slug, so two branches never pick the same one.
- `from` is where the rule came from, usually the PR whose Leak note asked for it. A rule nobody can trace is a candidate for deletion.
- Most rules come from Leak notes: when "Should have been caught at" is review, the fix PR adds a rule here.

## Rules

<!-- Example. Replace it with your own rules, or delete it. -->
- **R-order-date-inclusive** · `src/utils/order/` · A date range includes both boundary days. A change to a date comparison keeps `<=` on the end date. · Check: the TC-order-filter-date test covers the end date itself · from: example
