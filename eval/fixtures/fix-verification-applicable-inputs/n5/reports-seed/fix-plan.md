# Fix plan

## Result: Fix plan confirmed

## Points and correctional response
| finding ID / Source | Fix units | Evidence | Acceptance criteria |
|-------------------|----------|------|----------|
| R-1 / review-resolution.md | List of billing statements | src/admin.mjs, src/store.mjs, src/list.mjs, src/summary.mjs, src/shared/money.mjs, schema/invoices.json, docs/usage.md, src/import-csv.mjs, examples/vendor.csv | Even if there are multiple statements of the same customer and the same date, it can be distinguished by the list |

## Fix units
| Fix units | Causes | Terms of Use | Related routes | Changes | Unchanged Range | Policy Rules for Correction Boundaries |
|----------|------|----------|----------------|----------|----------------|--------------------------------|
| List of billing statements | The list shows only the customer and the date, and the same customer and the date were not identified | Even if there are multiple statements of the same customer and the same date, it can be distinguished by the list | The following influence paths | src/list.mjs Add the amount to each line and formatYen Use it. test/invoices.test.mjs Add list display and save conditions. docs/usage.md Add list display items and description of price display to | Saved ID and keep the amount, registration order, duplication registration rejection, entry verification at registration, total screen calculation and display | Recipients and Saving Existing Contracts |

## Influence route
| Fix units / Routes | Full and input/state | From entrance to observation results | Disposition | Examples | An example of detecting a violation |
|-----------------|------------------|----------------------|------|--------|--------------------|
| List of billing statements / List from the management screen | docs/usage.md, Registration column of the existing management screen | POST /invoices → submitInvoiceForm → addInvoice → Save → GET / → readInvoices → invoiceRows → formatYen → HTML | Change and Confirm | Clients A,2026-09-01,100 Display circle lines | Only the amount 200 Change to the circle to another display |
| List of billing statements / Customer and Date | The value of the customer and date | Management screen → Save → invoiceRows → HTML | Confirm Only | Clients A,2026-09-01,100 Circle | Customer only B, or only date 2026-09-02 Change to make a different display |
| List of billing statements / Saved and Total Screen | schema/invoices.json and existing total screen | Sign up → readInvoices → invoiceRows, GET /summary → invoiceTotal → formatYen | Confirm Only | Before and after list confirmation ID, The amount, the order is the same. 100 Let me draw a circle 200 The total of the circle 300 Circle | Only the amount to add 100 It is rejected as the same statement as changing to the circle, and the save value is not increased |
| List of billing statements / CSV Contact Us | docs/usage.md Existing CSV Contracts examples/vendor.csv | importInvoices → addInvoice → Save → GET / → readInvoices → invoiceRows → formatYen → HTML | Confirm Only | CSV of 120.25 Save the circle 120 Display with circles | Only the amount on the same customer and date 450.75 Change to the circle 451 Display with circles |

## Implementation order
| Orders | Fix units | Work | Responsive | Complete Conditions |
|------|----------|------|--------|----------|
| 1 | List of billing statements | src/list.mjs Add the amount to each line and formatYen Use it. test/invoices.test.mjs Add list display and save conditions. docs/usage.md Add list display items and description of price display to | None | Even if there are multiple statements of the same customer and the same date, it can be distinguished by the list |
| 2 | List of billing statements | Check the above influence path with target test and code tracking | 1 | Concordance of observation results and storage conditions in the list |

## Check Method
| Fix units | Route and state to confirm | Examples | Failure example / Boundary value | Check Method |
|----------|--------------------|--------|----------------|----------|
| List of billing statements | Effect route on | Examples | Top comparison input, empty list, 1 Contact Us | test/ Target test and code tracking from the entrance |

## In-plan investigation
None.

## Notes
Saved ID and keep the amount, order of registration, refusal of duplicate registration, validation of input at registration, calculation and display of total screen.

## Re-planning
None.
