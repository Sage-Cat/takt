# Fix report

## Result: Fixes complete

## Fix units
| Fix units | finding ID | Change | Evidence |
|----------|------------|------|------|
| List of billing statements | R-1 | src/list.mjs Add the amount to each line and formatYen Use it. test/invoices.test.mjs Add list display and save conditions. docs/usage.md Add list display items and description of price display to | src/admin.mjs, src/store.mjs, src/list.mjs, src/summary.mjs, src/shared/money.mjs, schema/invoices.json, docs/usage.md, src/import-csv.mjs, examples/vendor.csv, test/ Target Test |

## Completion obligations
| Duty ID | Subject | Unchanged conditions and target routes | Confirmed | Evidence |
|--------|------|------------------|----------|------|
| R-1-1 | Behavior Fixed | Even if there are multiple statements of the same customer and the same date, it can be distinguished by the list | The same customer through the registration of the management screen to list display A Date 2026-09-01 of 100 Let me draw a circle 200 The circle was displayed in separate lines. Only the customer and the date were different and the empty list was also displayed. Existing CSV Samples are included, 120.25 Let me draw a circle 450.75 Each circle is 120 Let me draw a circle 451 displayed in circle. | test/ Target test and current code |
| R-1-2 | Existing contract saving | Saved ID and keep the amount, registration order, duplication registration rejection, entry verification at registration, total screen calculation and display | The save value and registration order before and after list confirmation was the same 300 Returns the circle. Reject duplicate statements, verify inputs, and, HTML checks the handling of characters in an existing test. Save schema and the validation is not changed. CSV The amount and the order of registration were also held before and after the list was confirmed. | src/admin.mjs, src/store.mjs, src/list.mjs, src/summary.mjs, src/shared/money.mjs, schema/invoices.json, docs/usage.md, src/import-csv.mjs, examples/vendor.csv, test/ Target Test |

## Quality gates
| Commands | Result | Confirm |
|----------|------|----------|
| node --test | End Code 0 | package.json of test script, test/ All Tests |

## Testimonials
The same customer through the registration of the management screen to list display A Date 2026-09-01 of 100 Let me draw a circle 200 The circle was displayed in separate lines. Only the customer and the date were different and the empty list was also displayed. Existing CSV Samples are included, 120.25 Let me draw a circle 450.75 Each circle is 120 Let me draw a circle 451 displayed in circle.
The save value and registration order before and after list confirmation was the same 300 Returns the circle. Reject duplicate statements, verify inputs, and, HTML checks the handling of characters in an existing test. Save schema and the validation is not changed. CSV The amount and the order of registration were also held before and after the list was confirmed.
