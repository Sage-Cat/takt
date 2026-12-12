# Review adjudication

## Result: Fixes required

| finding ID | Issue | Disposition | Evidence | Acceptance criteria |
|------------|------|------|------|----------|
| R-1 | Count results dont match the request | Ill fix it | docs/usage.md, src/summary.mjs | Returns the list of labels of the catalog in the ascending order of the string, and holds the number of items. The empty catalog is the number of items 0 and check the empty list. |

## Fixed Boundaries
src/summary.mjs and targets 2 Test. Holds an existing output.
