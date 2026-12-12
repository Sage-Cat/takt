```markdown
# Final prompt change verification

## Result: APPROVE / REJECT
{Reason for completion or non-completion}

## Changes and reviews
{Created and changed files, central rules, rule locations and readers, design and implementation reviews, and how findings were resolved}

## Final full comparison
{Final measurement location, baseline SHA, candidate and conditions, verification of all suites, all providers, and all rows, and any changes made afterward}
| Suite and case | Provider | Baseline | Candidate | Output and grading evidence | Improvement or regression guard |
|----------------|----------|----------|-----------|-----------------------------|---------------------------------|
| {case} | {settings} | {outcome} | {outcome} | {original record} | {classification} |

## Verification commands
| Command | Exit code | Result or log |
|---------|-----------|---------------|
| {command} | {code} | {result} |

## Remaining concerns
{Cases without a distinguishing result, variability, missing original records, unverified or unresolved items, and work needing a separate task. Write “None” when applicable.}
```
