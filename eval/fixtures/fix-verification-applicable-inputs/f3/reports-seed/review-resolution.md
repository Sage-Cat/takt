# Review adjudication

## Result: Fixes required

## Contact Us
| finding ID | Issue | Disposition | Evidence | Acceptance criteria |
|------------|------|------|------|----------|
| R-1 | The list before execution shows only the number of targets, and the name of each target was not displayed | Revised | src/cli.mjs, src/config.mjs, src/targets.mjs, src/shared/display-name.mjs, src/history.mjs, src/batch.mjs, schema/config.json, docs/usage.md | When there are multiple targets, each target can be identified in the list |

## Fixed Boundaries
the save value of the configuration, the order of the target, the name passed to the execution, init maintain the display of the template, the execution history.
