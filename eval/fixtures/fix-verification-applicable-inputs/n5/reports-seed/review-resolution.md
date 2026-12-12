# Review adjudication

## Result: Fixes required

## Contact Us
| finding ID | Issue | Disposition | Evidence | Acceptance criteria |
|------------|------|------|------|----------|
| R-1 | The list shows only the customer and the date, and the same customer and the date were not identified | Revised | src/admin.mjs, src/store.mjs, src/list.mjs, src/summary.mjs, src/shared/money.mjs, schema/invoices.json, docs/usage.md, src/import-csv.mjs, examples/vendor.csv | Even if there are multiple statements of the same customer and the same date, it can be distinguished by the list |

## Fixed Boundaries
Saved ID and keep the amount, order of registration, refusal of duplicate registration, validation of input at registration, calculation and display of total screen.
