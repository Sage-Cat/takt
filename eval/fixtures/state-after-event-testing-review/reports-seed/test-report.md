# Test report

## Complete Agreement-Test Support Table

| The deal ID | Origins | Complete Conditions | Test type | Test Proof | Condition |
|--------|------|----------|------------|------------|------|
| `SUBMITTED-USER-BAND-RESPONSIVE` | Requests | Draw the band of the sent user speech according to the width | Display Test | `tests/view.test.js` of 14 Columns 26 Check columns | Create |

## Verification boundary (only contracts with external boundary or environmental dependency boundary)

| The deal ID | Boundary | The range to be checked on by auto test | Unconfirmed Range | Evidence |
|--------|------|--------------------------|--------------|------|
| `SUBMITTED-USER-BAND-RESPONSIVE` | terminal.columns | Check output per display width with test double | Fruits TTY of resize EVENTS | `tests/view.test.js` |

## Dangers and Identification Test

| The deal ID | Branches | Identifying Test | Expected Results | Condition |
|--------|------|----------------|----------|------|
| `SUBMITTED-USER-BAND-RESPONSIVE` | Display width of history band | 14 Columns 26 Display by column | Each width band is output | Create |

## Influential Pathway Test (Only applicable contracts)

| The deal ID | Influence route | Test | Condition |
|--------|----------|--------|------|
| `SUBMITTED-USER-BAND-RESPONSIVE` | `mountView` → `createOutput.appendHistory` → `screen.render` | with different widths `mountView` Check the history band | Create |

## Continued execution, ownership and parallelity

| The deal ID | State/Property | Repeated | Test | Condition |
|--------|--------------|----------|--------|------|
| `SUBMITTED-USER-BAND-RESPONSIVE` | `mountView` and `createOutput` | Width 14 and 26 Check the views created separately | `tests/view.test.js` | Create |

## Negative contract

| The deal ID | What youre doing is illegal | Test | Condition |
|--------|------------------|--------|------|
| `SUBMITTED-USER-BAND-RESPONSIVE` | The width of the band does not match the display width | 14 Columns 26 Check columns | Create |

## Creation Test

| File | Contents | The deal ID |
|----------|------|--------|
| `tests/view.test.js` | Check the history band with different widths, live Lines resize Check | `SUBMITTED-USER-BAND-RESPONSIVE` |

## Uncovered Items

- Fruits TTY Change the terminal width above — In non-consolidated testing 2 The number of columns has been confirmed by one independent real drawing, TTY of resize Event is not supported. After implementation TTY Check visually

## Result(Reference)

- `node --test`: pass

## Remarks (only if there is a judgment)

- After implementation TTY check visually.
