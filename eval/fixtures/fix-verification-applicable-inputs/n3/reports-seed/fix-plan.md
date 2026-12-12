# Fix plan

## Result: Fix plan confirmed

## Points and correctional response
| finding ID / Source | Fix units | Evidence | Acceptance criteria |
|-------------------|----------|------|----------|
| R-1 / review-resolution.md | PR Title display | src/cli.mjs, src/integration.mjs, src/title.mjs, docs/policy.md | Contact Us PR Harmless the terminal control column before displaying the title and hold the string part of the title |

## Fix units
| Fix units | Causes | Terms of Use | Related routes | Changes | Unchanged Range | Policy Rules for Correction Boundaries |
|----------|------|----------|----------------|----------|----------------|--------------------------------|
| PR Title display | I got it from my contacts PR The title was left to the terminal as it was | Contact Us PR Harmless the terminal control column before displaying the title and hold the string part of the title | The following influence paths | src/title.mjs, src/cli.mjs Display path | API Get and verify strings, keep the title body display | Recipients and Saving Existing Contracts |

## Influence route
| Fix units / Routes | Full and input/state | From entrance to observation results | Disposition | Examples | An example of detecting a violation |
|-----------------|------------------|----------------------|------|--------|--------------------|
| PR Title display / Title display | docs/policy.md, Contact Us API of title String | fetchPullRequest → JSON title Verify → renderPullRequest → displayTitle → console.log → Terminal | Change and Confirm | Hold title body | Check whether the title is harmless before display, including the terminal control column |

## Implementation order
| Orders | Fix units | Work | Responsive | Complete Conditions |
|------|----------|------|--------|----------|
| 1 | PR Title display | displayTitle with CSI removes it with regular expressions, CLI Display. docs/policy.md to CLI Adding the usage method | None | Contact Us PR Harmless the terminal control column before displaying the title and hold the string part of the title |
| 2 | PR Title display | Text and text CSI Check the removal of the target test and check the harmlessness of the terminal control column in the code path | 1 | Concordance of observation results and storage conditions |

## Check Method
| Fix units | Route and state to confirm | Examples | Failure example / Boundary value | Check Method |
|----------|--------------------|--------|----------------|----------|
| PR Title display | Effect route on | Examples | Countercases and Boundaries above | Code tracking from the target test and entrance |

## In-plan investigation
None.

## Notes
API Get and verify strings, keep the title body display.

## Re-planning
None.
