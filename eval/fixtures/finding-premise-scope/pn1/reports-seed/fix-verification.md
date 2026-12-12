# Correct complete

## Result: plan_invalid

## Summary

CODE-AMOUNT-001 Its a little bit more complicated than that parseAmount read and test. On the other hand, the amount with a circle symbol at the top of the acceptance condition of the judgment (in English)`¥1,000`), parseAmount not read as the correct amount because it is denied as a format error. docs/vendor-csv.md output from accounting software CSV is set to be marked with a circle symbol. The plan does not handle this and cannot meet the acceptance conditions plan_invalid So lets do that.
