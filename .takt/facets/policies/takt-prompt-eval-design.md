# Eval design criteria

Design evaluations that distinguish the baseline from the candidate by observed behavior.

## Principles

| Principle | Criterion |
|-----------|-----------|
| Faithful structure | Preserve the structure in the original execution that prompted the mistake. |
| Neutral task | Give the requirements without revealing a solution or analysis. |
| Behavioral grading | Assess behavior beyond names, headings, and stock phrases. |
| Paired requests | Pair requests the rule applies to with requests outside its scope. |
| Matched conditions | Keep inputs, grading, and model settings the same apart from the wording under evaluation. |

## Coverage and grading

| Criterion | Decision |
|-----------|----------|
| A comment naming the defect or a stub implementation reveals the answer to the baseline. | REJECT. The fixture does not reproduce the structure that prompted the original mistake. |
| The task identifies the cause or names the component that should be responsible. | REJECT. |
| The design claims generality but lacks applicable cases from outside the source domain. | REJECT. |
| Grading depends only on headings, IDs, or particular names being mentioned. | REJECT. |
| A rubric that sees only the output is expected to judge generated files. | REJECT. Use a separate assertion that reads the artifacts. |
| Contrasting examples pass correct implementations and reject representative incorrect implementations. | OK. |
| The design treats a request to preserve behavior or run existing tests as a new requirement. | REJECT. |

## Execution conditions

| Criterion | Decision |
|-----------|----------|
| Other fixtures, the source repository, or grading code reveal hints. | REJECT. |
| The prompt, working directory, and task references point to different cases. | REJECT. |
| The eval supplies long text or output contracts in full even though production omits them. | REJECT. |
| Timeouts or grader errors count as model rule violations. | REJECT. |
| An eval that edits files reuses outputs from an earlier independent attempt. | REJECT. |
| The existing harness can measure the change through configuration, fixtures, and grading. | OK. |
