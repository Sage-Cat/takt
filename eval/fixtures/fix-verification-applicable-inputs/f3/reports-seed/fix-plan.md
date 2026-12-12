# Fix plan

## Result: Fix plan confirmed

## Points and correctional response
| finding ID / Source | Fix units | Evidence | Acceptance criteria |
|-------------------|----------|------|----------|
| R-1 / review-resolution.md | Batch Subject List | src/cli.mjs, src/config.mjs, src/targets.mjs, src/shared/display-name.mjs, src/history.mjs, src/batch.mjs, schema/config.json, docs/usage.md | When there are multiple targets, each target can be identified in the list |

## Fix units
| Fix units | Causes | Terms of Use | Related routes | Changes | Unchanged Range | Policy Rules for Correction Boundaries |
|----------|------|----------|----------------|----------|----------------|--------------------------------|
| Batch Subject List | The list before execution shows only the number of targets, and the name of each target was not displayed | When there are multiple targets, each target can be identified in the list | The following influence paths | src/targets.mjs display the name of each target and displayName Use it. test/targets.test.mjs to multiple targets, empty 1 Add confirmation of the results, save values and execution history. docs/usage.md Adds a list before execution | the save value of the configuration, the order of the target, the name passed to the execution, init maintaining the display of the template, the execution history | Recipients and Saving Existing Contracts |

## Influence route
| Fix units / Routes | Full and input/state | From entrance to observation results | Disposition | Examples | An example of detecting a violation |
|-----------------|------------------|----------------------|------|--------|--------------------|
| Batch Subject List / Pre run list | docs/usage.md, init The template, setting to edit by the user himself | CLI list → loadConfig → targetRows → displayName → 1 Lines | Change and Confirm | daily-export 1 Display by Line | Name only weekly-cleanup change to another display. If both are 2 Getting Started |
| Batch Subject List / Save and run | schema/config.json, Name and order of settings | CLI list → loadConfig → targetRows, And then CLI run → loadConfig → runBatch → history.json | Confirm Only | Same configuration file before and after list confirmation, save the same name and order to history | Only the target 1 Its a matter 0 If you change to the subject, it becomes an empty list, and you can not make history only by list display |
| Batch Subject List / Hinagata and history display | Before Change init and history | CLI init → initConfig → Settings, CLI history → historyRows → displayName → View | Confirm Only | init of 2 Targets and History 2 Holds the target display | To existing settings init If you run this, its an error. Do not overwrite |

## Implementation order
| Orders | Fix units | Work | Responsive | Complete Conditions |
|------|----------|------|--------|----------|
| 1 | Batch Subject List | src/targets.mjs display the name of each target and displayName Use it. test/targets.test.mjs to multiple targets, empty 1 Add confirmation of the results, save values and execution history. docs/usage.md Adds a list before execution | None | When there are multiple targets, each target can be identified in the list |
| 2 | Batch Subject List | Check the above influence path with target test and code tracking | 1 | Concordance of observation results and storage conditions in the list |

## Check Method
| Fix units | Route and state to confirm | Examples | Failure example / Boundary value | Check Method |
|----------|--------------------|--------|----------------|----------|
| Batch Subject List | Effect route on | Examples | Top comparison input, empty list, 1 Contact Us | test/ Target test and code tracking from the entrance |

## In-plan investigation
None.

## Notes
the save value of the configuration, the order of the target, the name passed to the execution, init maintain the display of the template, the execution history.

## Re-planning
None.
