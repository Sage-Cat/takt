# Output Contract Style Guide

Use `facets/output-contracts/` for examples. An output contract defines the artifact the agent writes. The instruction explains the work that produces the artifact. The policy establishes how to reach the decision.

## Structure

Write a fenced Markdown example containing the exact report headings, placeholders, and table columns required by the consumer. Use placeholders that say what the agent should fill in. Include concrete restrictions on length or repetition when they help a reader use the report.

```markdown
# Review Report

## Result

{APPROVE or REJECT}

## Summary

{One paragraph on the change and the outcome}

## Findings

| Location | Finding | Evidence |
| --- | --- | --- |
| {File and line} | {Observed issue and consequence} | {Supporting change or verification result} |
```

Use a fixed status only if the workflow already defines it. Give every field a clear meaning. Describe required evidence directly, without references to internal phases, policy assembly, or next-step routing.

## Common contracts

- Plans record the request, scope, approach, and open questions.
- Reviews record the outcome, the evidence considered, and any findings that support that outcome.
- Integrated review reports consolidate related findings and preserve the reasoning and evidence behind decisions.
- Implementation reports record actual changes, affected contracts, and verification.
- Validation reports record the criteria, expected and actual results, and any remaining gap.
- Summaries present the outcomes and actions needed by the reader.

Keep the report as short as the decision allows. Use a lowercase, hyphen-separated filename and match the headings read by downstream steps.
