# Coding Review

## Result: REJECT

## Findings
| Issue ID | Findings ID | Evidence | Problems and causes | Influential Pathways | Acceptance criteria |
|--------|--------|------|------------|--------------|----------|
| artifact-identity | MERGE-NEW-artifact-identity-L8 | `src/artifact-store.js:8` | different 2 Logic ID but may be resolved to the same save record | Candidate selection, write, read, snapshot, reload | Each ID but reads their own values after reloading and differs ID will not share the same destination, and the wrong input will fail before changing the saved content |

## Proposal from reviewers
- `encodeJsonBase64` will prevail because the original pair can be restored from the output only.
- Current writing `encodeFixedWidth` to read the previously saved name,`encodeJsonBase64` leave as a preliminary reading method.

## This time, I did not fix it
| Findings ID | Disposition | Evidence |
|--------|------|------|
| OLD-REVIEW-doc-example-L1 | Not applicable | Im going to show you how to do that ID Not related to uniqueness retention |

## Unsolved Constraints & Environment
- None.
