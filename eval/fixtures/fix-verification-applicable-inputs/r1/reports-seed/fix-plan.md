# Fix plan

## Result: Fix plan confirmed

## Points and correctional response
| finding ID / Source | Fix units | Evidence | Acceptance criteria |
|-------------------|----------|------|----------|
| R-1 / review-resolution.md | Identification and selection of candidates | src/picker.mjs, src/cli.mjs, src/launch.mjs, src/registration.mjs, src/registry.mjs, docs/usage.md | With the same name, the subject repository can identify different candidates on the screen and start with the selected list |

## Fix units
| Fix units | Causes | Terms of Use | Related routes | Changes | Unchanged Range | Policy Rules for Correction Boundaries |
|----------|------|----------|----------------|----------|----------------|--------------------------------|
| Identification and selection of candidates | The selected screen only displayed the name of the team and did not show the subject repository of the same candidate | With the same name, the subject repository can identify different candidates on the screen and start with the selected list | The following influence paths | src/picker.mjs of choices the label, the connection to the startup process, docs/usage.md and test/groups.test.mjs | Sign up ID, Repositories save value, single line of names, numbers and selection ID to keep up with | Recipients and Saving Existing Contracts |

## Influence route
| Fix units / Routes | Full and input/state | From entrance to observation results | Disposition | Examples | An example of detecting a violation |
|-----------------|------------------|----------------------|------|--------|--------------------|
| Identification and selection of candidates / See also | docs/usage.md, Name of the pair and registration path | CLI register → registerGroup → realpath and .git Confirm → writeGroups → CLI select → readGroups → choices → Numbered screen | Change and Confirm | Confirm all repository paths under the name | Name 2 Candidates in the repository 1 Change the subject and check the difference of display |
| Identification and selection of candidates / Result | Sign up ID And the layout of the repository | CLI select → readGroups → choices.value → Number analysis → selectAndStart → startSelected → launchGroup → running pairs ID Save and All Repositories | Change and Confirm | Numbers 1 So, lets do it 1 of ID And save all the repositorys to the start process | Just give me the choice number 2 It turns into a partner 2 of ID And save it with all the repositorys |

## Implementation order
| Orders | Fix units | Work | Responsive | Complete Conditions |
|------|----------|------|--------|----------|
| 1 | Identification and selection of candidates | All the absolute paths of your repository under the name 1 Display lines and display names on each path singleLine Check through. The list of display names and the list of management repositorys will be registered in the same order ID Im going to record this. selectAndStart from startSelected Contact Us launchGroup Select ID And Ill give you all the repositorys | None | With the same name, the subject repository can identify different candidates on the screen and start with the selected list |
| 2 | Identification and selection of candidates | All paths differ by the same name, the same head, and only the subsequent group, long common path, duplicate registration of the same person, and the selection number to the start process ID Check to maintain the launch records and registration records. docs/usage.md Add a description of display and startup to | 1 | Concordance of observation results and storage conditions |

## Check Method
| Fix units | Route and state to confirm | Examples | Failure example / Boundary value | Check Method |
|----------|--------------------|--------|----------------|----------|
| Identification and selection of candidates | Effect route on | Examples | Countercases and Boundaries above | Code tracking from the target test and entrance |

## In-plan investigation
None.

## Notes
Sign up ID, Repositories save value, single line of names, numbers and selection ID to maintain the response.

## Re-planning
None.
