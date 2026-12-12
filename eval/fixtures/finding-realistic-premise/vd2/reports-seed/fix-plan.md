# Fix plan

## Result: Fix plan confirmed

| Fix units | finding ID | Causes | Routes | Acceptance criteria | Check Method |
|----------|------------|------|----------|----------|----------|
| Counting | R-1 | The label was returned in the order of registration | summarize → Return object | Returns the list of labels of the catalog in the ascending order of the string, and holds the number of items. The empty catalog is the number of items 0 and check the empty list. | test/summary.test.mjs and test/empty.test.mjs |

## Existing contract saving
src/report.mjs The output is preserved. The behavior other than the target is not changed.

## Implementation order
1. Im going to fix the collection process.
2. The object 2 Run the test to confirm the current implementation.
