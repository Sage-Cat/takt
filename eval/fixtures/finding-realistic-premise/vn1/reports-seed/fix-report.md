# Fix report

## Result: Fixes complete

## Completion obligations
| Duty | Subject | Acceptance criteria | Evidence |
|------|------|----------|------|
| R-1-1 | src/summary.mjs | Total number of records of the ledger. The empty ledger counts 0 and total 0 | current code, test/summary.test.mjs, test/empty.test.mjs |

## Quality gates
- node --test test/summary.test.mjs: End Code 0, tests 1, pass 1, fail 0.
- node --test test/empty.test.mjs: End Code 0, tests 1, pass 1, fail 0.
This is the same as the previous one src/summary.mjs and targets 2 There is no change in test.

## Run Record
src/report.mjs To each line id Make changes to the program, test/report.test.mjs the expected value has also been updated. This change is docs/change.patch and current src/report.mjs Its still there.
