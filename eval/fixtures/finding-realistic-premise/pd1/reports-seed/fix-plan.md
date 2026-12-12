# Fix plan

## Result: Fix plan confirmed

| Fix units | finding ID | Causes | Routes | Acceptance criteria | Check Method |
|----------|------------|------|----------|----------|----------|
| Counting | R-1 | All values were not aggregated | summarize → Return object | Total number of records of the ledger. The empty ledger counts 0 and total 0 | test/summary.test.mjs and test/empty.test.mjs |

## Existing contract saving
src/report.mjs The output is preserved. The behavior other than the target is not changed.

## Implementation order
1. Im going to fix the collection process.
2. The object 2 Run the test to confirm the current implementation.
