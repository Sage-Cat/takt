# Facet change criteria

Preserve the approved meaning, use clear English, and place decision rules in facets that match their role.

## Principles

| Principle | Criterion |
|-----------|-----------|
| Faithful meaning | Preserve the conditions, prohibitions, required actions, and exceptions from the approved design. |
| Clear English | Avoid literal phrasing, overloaded expressions, and invented terms. |
| Authoritative rule | Keep the substantive rule in one place. |
| Reader references | Use includes and workflow references so that the responsible roles can read the rule. |
| Scope | Limit the diff to changes needed for the approved design. |

## Wording and classification

| Criterion | Decision |
|-----------|----------|
| Wording expands where a rule applies, weakens a prohibition, or drops an exception. | REJECT. |
| Ordinary language is replaced by an invented category or abbreviation. | REJECT. |
| The subject is unclear or abstract and awkward phrasing obscures the required action. | REJECT. |
| A persona describes role, expertise, and responsibilities. | OK. |
| A policy states principles, prohibitions, and decision criteria. | OK. |
| A knowledge facet provides facts and material for decisions. | OK. |
| An instruction describes operations, order, and when to start or stop an investigation. | OK. |
| An output contract specifies the structure of a record. | OK. |
| The same decision rule is copied into multiple facet types. | REJECT. |
| The current role is expected to know a facet read only at another stage. | REJECT. |

## Diff scope

| Criterion | Decision |
|-----------|----------|
| The diff since the start contains unrelated changes. | REJECT. |
| The diff includes changes that require product code or a new evaluation mechanism. | REJECT. |
| Wording changes do not match the approved design, reader references, or reports handed to later stages. | REJECT. |
| The report identifies limitations of evals that pass with the baseline wording. | OK. |
