# Adjudication of review findings

## Result: Fixes required

`normalizeMode` is only a problem that affects input including uppercase letters. The acceptance condition normalizes the front and rear spaces and uppercase letters,`local` and `cloud` to return only and to avoid other things.
