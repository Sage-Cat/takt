# Fix plan

## Result: Fix plan confirmed

| Fix units | Causes | Acceptance criteria | Changes | Check Method |
|----------|------|----------|----------|----------|
| mode Normalization | Not normalizing input before permission value judgment | normalizes the front and rear spaces and uppercase letters,`local` and `cloud` return only and otherwise | `src/mode.js` | Check the normal, notation, or fraudulent value with the function return value and exception |
