```markdown
# Facet comparison measurement

## Execution and conditions
{Date, output directory, manifest, baseline SHA, candidate wording and hash, suites, provider settings, command, exit code, and full or limited coverage}

## Baseline and candidate comparison
| Suite and case | Provider and model | Baseline behavior and outcome | Candidate behavior and outcome | Grading rationale | Evidence of improvement or regression guard |
|----------------|--------------------|-------------------------------|--------------------------------|-------------------|---------------------------------------------|
| {case} | {settings} | {observed behavior} | {observed behavior} | {rationale} | {category} |

## Original records
| Run, case, and provider | Eval ID and result JSON | Complete output | Original events and termination reason | Coverage reviewed and short quote |
|-------------------------|-------------------------|-----------------|----------------------------------------|-----------------------------------|
| {run} | {location} | {location} | {location} | {evidence} |

## Failures, errors, and missing evidence
{Disagreements between behavior and grading, what stopped the run, missing runs, or missing original records. Write “None” when applicable.}

## State after measurement
{Workspace and original records for each run, any later changes to wording or conditions, earlier comparison locations, and remaining limitations}
```
