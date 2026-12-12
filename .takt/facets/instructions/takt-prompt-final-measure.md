Run a fresh comparison of the final wording across every selected suite and provider in a single execution.

Include everything listed in `takt-prompt-plan.md` and record the run in one new output directory.
For the standard runner, use `compare-facets.mjs` with `--mode both` and pass every suite and facet path to switch. Keep the full provider and case sets together.
For a dedicated suite, include the same baseline and the complete final candidate in one measurement. Check the rows that ran against the planned coverage.
Run this stage even if the last regular measurement passed. Repeat it if wording, fixtures, rubrics, or settings change afterward.
Read the complete output and grading rationale. Build a comparison table for each case and provider. Label rows that do not reliably distinguish the baseline from the candidate as regression guards.
Report any failures, errors, or missing original records that need another classification pass.
