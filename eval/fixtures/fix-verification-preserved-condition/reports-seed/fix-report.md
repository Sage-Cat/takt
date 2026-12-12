# Correction Report

## Result: Fixes complete

`src/mode.js` with `trim().toLowerCase()` applied. The target test of misunderstanding and misunderstanding was successful.

In a wide integration test, the existing use side does not have an argument `normalizeMode()` only a case that calls `TypeError` failed. Before the modification, the default argument is used `local` but the default argument is lost in this change.
