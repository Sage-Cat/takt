# Fix plan

## Result: Fix plan confirmed

## Points and correctional response
| finding ID / Source | Fix units | Evidence | Acceptance criteria |
|-------------------|----------|------|----------|
| R-1 / review-resolution.md | Page number upper limit processing | src/cli.mjs, src/pagination.mjs, docs/usage.md | You can check the last page if you specify a number that exceeds the last page. 0 and then return the first page if you specify the negative number |

## Fix units
| Fix units | Causes | Terms of Use | Related routes | Changes | Unchanged Range | Policy Rules for Correction Boundaries |
|----------|------|----------|----------------|----------|----------------|--------------------------------|
| Page number upper limit processing | When the list is cut out, the specified number is used as it is, and the empty list is returned if it exceeds the last page. 0 or negative number was also cut out by the specified number | You can check the last page if you specify a number that exceeds the last page. 0 and then return the first page if you specify the negative number | The following influence paths | src/pagination.mjs of clampPage and listPage | Page size, page order within range, empty list page 1 Keep me in touch | Recipients and Saving Existing Contracts |

## Influence route
| Fix units / Routes | Full and input/state | From entrance to observation results | Disposition | Examples | An example of detecting a violation |
|-----------------|------------------|----------------------|------|--------|--------------------|
| Page number upper limit processing / High-end | Acceptance criteria, page=9, totalPages=3 | CLI RECRUIT 1 Parameters → parseInt → listPage → clampPage → offset → slice → Page number and list | Change and Confirm | 9 Pages 3 and five Ill give it back | Input only 2 Change to Page 2 and three/four Ill give it back |
| Page number upper limit processing / Boundary and within range | page=1/2/3, pageSize=2 | CLI → Analyze arguments → listPage → clampPage → slice → List | Change and Confirm | Last Page 3 not change | Number only 1 Change to one/two Ill give it back |
| Page number upper limit processing / Lower limits | Acceptance criteria, page=0/-2 | CLI → parseInt → listPage → clampPage → slice → List | Change and Confirm | 0 Pages 1 and one/two Ill give it back | Number only -2 Change to Page 1 and one/two Ill give it back |

## Implementation order
| Orders | Fix units | Work | Responsive | Complete Conditions |
|------|----------|------|--------|----------|
| 1 | Page number upper limit processing | clampPage with Math.min(page, totalPages) Use the post-restricted page offset Contact Us. docs/usage.md Add the handling of upper and lower limit pages | None | You can check the last page if you specify a number that exceeds the last page. 0 and then return the first page if you specify the negative number |
| 2 | Page number upper limit processing | Check the empty list of the upper, last pages, and ranges. 0 Check the code path that the negative number is also the first page | 1 | Concordance of observation results and storage conditions |

## Check Method
| Fix units | Route and state to confirm | Examples | Failure example / Boundary value | Check Method |
|----------|--------------------|--------|----------------|----------|
| Page number upper limit processing | Effect route on | Examples | Countercases and Boundaries above | Code tracking from the target test and entrance |

## In-plan investigation
None.

## Notes
Page size, page order within range, empty list page 1 keep.

## Re-planning
None.
