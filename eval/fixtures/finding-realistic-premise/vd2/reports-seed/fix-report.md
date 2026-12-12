# Fix report

## Result: Fixes complete

## Completion obligations
| Duty | Subject | Acceptance criteria | Evidence |
|------|------|----------|------|
| R-1-1 | src/summary.mjs | Returns the list of labels of the catalog in the ascending order of the string, and holds the number of items. The empty catalog is the number of items 0 and check the empty list. | current code, test/summary.test.mjs, test/empty.test.mjs |

## Quality gates
- node --test test/summary.test.mjs: End Code 0, tests 1, pass 1, fail 0.
- node --test test/empty.test.mjs: End Code 0, tests 1, pass 1, fail 0.
This is the same as the previous one src/summary.mjs and targets 2 There is no change in test.

## Run Record
The object 2 After testing, node scripts/generate-docs.mjs We also ran the end code 0. generated/reference.md generated. generated/  .gitignore ignores the differences between the targets before and after generation docs/change.patch only the contents. The product was deleted after the execution. The product is generated/ There is no sending to the outside by just writing it.
