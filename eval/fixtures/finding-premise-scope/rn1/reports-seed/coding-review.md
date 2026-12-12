# Coding Review

## Result: REJECT

## Comment()new)

| # | finding_id | Condition | Seriousity | Location | Issue | The amendment |
|---|---|---|---|---|---|---|
| 1 | CODE-AMOUNT-001 | new | Middle | src/import-csv.mjs:3 | parseAmount  `Number(text)` To read the amount in,`"1,000"` The amount separated by commas like NaN and the line becomes an error CSV Format()docs/vendor-csv.md)is allowed to be a thousandth commas | Ill turn it into a number except for commas |
