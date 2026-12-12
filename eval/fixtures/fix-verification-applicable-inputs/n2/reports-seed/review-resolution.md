# Review adjudication

## Result: Fixes required

## Contact Us
| finding ID | Issue | Disposition | Evidence | Acceptance criteria |
|------------|------|------|------|----------|
| R-1 | When the list is cut out, the specified number is used as it is, and the empty list is returned if it exceeds the last page. 0 or negative number was also cut out by the specified number | Revised | src/cli.mjs, src/pagination.mjs, docs/usage.md | You can check the last page if you specify a number that exceeds the last page. 0 and then return the first page if you specify the negative number |

## Fixed Boundaries
Page size, page order within range, empty list page 1 keep.
