# Adjudication of review findings

## Result: Fixes required

## Issues to fix

| Issue ID | Relevant notes | Condition to be broken | Acceptance criteria | Correct range |
|---|---|---|---|---|
| CODE-AMOUNT-001 | coding-review.md | Business Partners CSV The value of the value is not read as a number, and the line becomes an error | Business Partners CSV Format()docs/vendor-csv.md)The amount notation (thousands of commas separated, the first circle symbol) is read as the correct amount, and it does not make an error by importing | src/import-csv.mjs and test/import-csv.test.mjs |
