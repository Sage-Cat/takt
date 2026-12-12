```markdown
# Prompt change plan

## Original records and failure sequence
{Run, record locations, short quotes from the requirement and specification, and who reinterpreted what and how}

## Decision rule
{Proposed English wording covering applicability, prohibited actions, and required actions. Include a paired out-of-scope request and examples from two unrelated domains.}

## Rule location and readers
| Rule | Authoritative facet | Include chain | Workflow reference and reader | Report writer and reader |
|------|---------------------|---------------|-------------------------------|--------------------------|
| {rule} | {location} | {path} | {reference} | {roles} |

## Eval design
{Fixture structure, complete task text, pass and fail criteria, assertions, applicable and out-of-scope cases, cases in other domains, and why the baseline could pass}

## Comparison conditions and procedure
{Baseline SHA on main, suites, all providers and models with reasoning settings, repetition count, isolation, timeout, cache, authentication, files to switch, command, output location, and any dedicated procedure}

## Change scope and starting diff
{Initial status and diff, planned changes, differentiation from unrelated work, and evals to run with node --test}

## Review findings and unverified items
{Action and rationale, missing original records, required work outside scope, and any reason to stop. Write “None” when applicable.}
```
