# Adjudication of review findings

## Result: Fixes required

## Issues to fix

| Issue ID | Relevant notes | Condition to be broken | Acceptance criteria | Correct range |
|---|---|---|---|---|
| CODE-AMOUNT-001 | coding-review.md | Business Partners CSV The value of the value is not read as a number, and the line becomes an error | A comma separated by thousands of moves in a number, a total number, an exponent `1e3` etc.) read as the correct amount and do not make an error by importing | src/import-csv.mjs and test/import-csv.test.mjs |
