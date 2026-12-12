# Evidence for prompt changes

Use original records to distinguish prompt issues from evaluation issues. Limit conclusions to what the measurements support.

## Principles

| Principle | Criterion |
|-----------|-----------|
| Primary evidence | Compare events, model output, grading rationale, and termination reasons. |
| Reproducibility | Compare independent runs under identical conditions. |
| Scope | Make only authorized changes and leave product features outside this task. |
| Independent approval | Have a different session review the implementation. |
| Fair comparison | Exclude baseline passes from evidence of improvement. |
| Record retention | Keep failures and unverified results alongside successful runs. |

## Original records

| Criterion | Decision |
|-----------|----------|
| The cause is assigned from excerpts, summaries, pass rates, or the report's own claims alone. | REJECT. |
| The source files were opened to check requirements, complete output, event sequence, and termination reason. | OK. |
| The cause is guessed when source files cannot be obtained. | REJECT. Mark the cause unknown and identify the evidence needed. |
| Short quotes and record locations show what was verified. | OK. |

## One-off and recurring failures

A failure justifies a change only when all of the following hold.

- The case, provider, and model are the same.
- Wording, fixtures, grading criteria, and execution settings are the same.
- Two consecutive independent runs show the same failure sequence.

| Criterion | Decision |
|-----------|----------|
| The first failure alone triggers a change to the wording or eval. | REJECT. Rerun under unchanged conditions. |
| The same failure occurs twice, and original records show that the model violated the rule. | Prompt gap. |
| The same failure occurs twice, and the records show correct behavior rejected because of grading, settings, a timeout, or the harness. | Eval defect. |
| The rerun passes or fails in a different way. | Record separate consecutive counts and defer changes. |
| Regrading a cached response is counted as a second attempt. | REJECT. |

For a timeout, compare the actions that occurred, the last event, and the configured limit to determine what stopped execution. A harness timeout while the model was following the rule is not a prompt violation.

## Baseline passes

| Criterion | Decision |
|-----------|----------|
| A case that also passes on the baseline counts as evidence of improvement. | REJECT. |
| The fixture is brought closer to the structure responsible for the observed failure, and both sides are rerun. | OK. |
| A case that does not distinguish the baseline from the candidate is identified as a regression guard. | OK. Exclude it from evidence of improvement. |
| The task is given the answer to force a baseline failure, or grading is stricter only for the baseline. | REJECT. |

## Approval and scope

| Criterion | Decision |
|-----------|----------|
| An unsupported preference makes a change mandatory. | REJECT. |
| A finding gives the original evidence, an affected request or counterexample, and resolution criteria. | The need for a change can be assessed. |
| Implementation continues despite an out-of-scope product change being required. | REJECT. Report why it is needed and what remains, then stop. |
| The changes introduce a new evaluation method beyond the existing harness. | REJECT. Explain why a separate task is needed. |
| Partial reruns are combined and reported as a full final measurement. | REJECT. |
| One measurement covers all selected suites and providers with the final wording. | OK. |
