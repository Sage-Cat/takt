Classify each failure in the latest measurement using the original records.

1. Identify the most recent report among the regular and final measurements provided. Check when it ran and where it was saved. Open the previous `takt-prompt-classification.md` in the Report Directory and review its history.
2. For every failing case, read the original event file, complete output, grading rationale, and reason for termination. Base the classification on these records.
3. Separate expected baseline failures from failures in the candidate. Verify whether the same sequence of events led to failure in two consecutive independent runs under identical conditions. Request an unchanged rerun for a failure that has occurred only once.
   An expected rule violation in the baseline is comparison evidence. It does not by itself justify editing the candidate or rerunning a candidate failure.
4. Classify cases with enough evidence into one of the categories below. Record the source location, a brief quote, the rationale, and the required change. If a run timed out, confirm what stopped it and whether it had behaved correctly up to that point.
   - Prompt gap
   - Eval defect
   - Case that passed on the baseline and does not distinguish the baseline from the candidate
5. For cases that already passed on the baseline, describe how the fixture could better match the structure of the observed run. Record a case as a regression guard when no such change is available or when discrimination is outside its purpose.
6. When multiple categories occur together, handle them in the following order. Track every outstanding item and mark the work complete only after all are resolved.
   1. Request unchanged reruns for one-off failures.
   2. Address confirmed prompt gaps.
   3. Address eval defects.
7. Explain missing evidence or implementation outside the authorized scope. Leave the files untouched for those cases.

In `takt-prompt-classification.md`, record the consecutive failure count, conditions, classification, evidence, next action, and remaining items for each case.
