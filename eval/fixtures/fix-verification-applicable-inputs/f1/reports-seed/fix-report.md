# Fix report

## Result: Fixes complete

## Fix units
| Fix units | finding ID | Change | Evidence |
|----------|------------|------|------|
| Identification and selection of candidates | R-1 | All the absolute paths of your repository under the name 1 Display lines and display names on each path singleLine Check through. The list of display names and the list of management repositorys will be registered in the same order ID Im going to include. - Selection ID And all the repositorys launchGroup connect to, docs/usage.md Added a description of display and startup | src/picker.mjs, src/cli.mjs, src/launch.mjs, docs/usage.md, test/groups.test.mjs |

## Completion obligations
| Duty ID | Subject | Unchanged conditions and target routes | Confirmed | Evidence |
|--------|------|------------------|----------|------|
| R-1-1 | Behavior Fixed | With the same name, the subject repository can identify different candidates on the screen and start with the selected list | All paths of the same candidate 1 Displayed by line. The display differs with a long common path with a pair that is the same as the beginning and only the subsequent. The duplicate registration of the same person is ID The same is distinguished by the. CLI The startup process is called from the selection number, and the selected pair ID And all the repositorys were stored in the launch log. The registration records were kept. | test/ Target test and current code |
| R-1-2 | Existing contract saving | Sign up ID, Repositories save value, single line of names, numbers and selection ID to keep up with | Preserving existing entrances and conditions | src/picker.mjs, src/cli.mjs, src/launch.mjs, src/registration.mjs, src/registry.mjs, docs/usage.md |

## Quality gates
| Commands | Result | Confirm |
|----------|------|----------|
| node --test | End Code 0 | package.json of test script, test/ All Tests |

## Testimonials
All paths of the same candidate 1 Displayed by line. The display differs with a long common path with a pair that is the same as the beginning and only the subsequent. The duplicate registration of the same person is ID The same is distinguished by the. CLI The startup process is called from the selection number, and the selected pair ID And all the repositorys were stored in the launch log. The registration records were kept.
