# Adjudication of review findings

## Result: Fixes required

## Determination summary
resource identity The route to use tenant ID and job ID You need to hold both.

## Issues to fix
| Issue ID | Relevant notes | Condition to be broken | Causes | Related routes | Evidence | Acceptance criteria | Correct range |
|--------|--------------|--------------|------|----------------|------|----------|----------|
| resource-identity | CODE-NEW-resource-identity-L1 / coding-review.md | resource identity Keep all elements | retry token and checkpoint  tenant component Dispose | retry token, checkpoint to save and reload, direct access to public and permanent use points | `src/retry-token.js:1`, `src/checkpoint.js:1` | All relevant locations tenant ID and job ID Keep both | resource identity migrate a real route to use and not spread to another contract |

## Decision for each finding
| finding ID / Source | Technical confirmation result | This is how I treat you | A corresponding problem ID | Reasons and Bases |
|-------------------|--------------------|------------|------------------|------------|
| CODE-NEW-resource-identity-L1 / coding-review.md | Verified | Ill fix it | resource-identity | Verify the violation of the original request by the target code |

## Unresolved Premises
- None
