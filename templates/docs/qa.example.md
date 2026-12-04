# QA Test Sheet (example)

This file shows the format. `check:tc` only reads files named `qa.md`, so it does not check this one.
To use it, create `docs/{domain}/qa.md` and fill in the table below.

- A TC ID is not a sequence number. It is `TC-{domain}-{feature-slug}`, so two branches never pick the same one.
- Add new TCs at the end of the file. Fill in `Result` only after the TC has actually been run.
- Allowed `Verify` values: `unit`, `e2e`, `smoke`, `agent`, `manual (reason)`.

| TC ID | Test Case | Pre-Condition | Test Steps | Expected Result | Priority | Verify | Result |
| --- | --- | --- | --- | --- | --- | --- | --- |
| TC-order-list-load | First load of the list | None | Open `/orders` | A loading state shows, then the orders appear in the table | High | unit, smoke | - |
| TC-order-filter-date | Date range filter | List is loaded | Enter a start and end date → Search | The list is requested again for that range. Both boundary days are included | High | unit, e2e | - |
