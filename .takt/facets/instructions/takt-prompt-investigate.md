Trace how the failure unfolded in the execution records. Design the decision rule and its eval.

1. Open the trace, reports, `context/task/order.md`, and original event files under the specified `.takt/runs/{slug}/`. Check the original requirements and specifications. Record who reinterpreted which part and how. Use the original records alongside summaries.
2. Record `git status --short` and the diff at the start. Distinguish changes for this task from unrelated work.
3. State when the rule applies, then what it prohibits and what it requires. Pair applicable requests with requests outside the rule's scope. Apply the rule to two domains unrelated to the source case.
4. Trace the authoritative facet, include chain, and workflow references in the actual files. Record who reads the rule. Identify the writers and readers of any reports whose handoff changes.
5. Read `eval/README.md`, `eval/suite-registry.mjs`, `eval/scripts/prepare.mjs`, and the selected suites. Design the fixture, complete task text, rubric, assertion, and both applicable and out-of-scope cases. Explain why the baseline might pass.
6. Select the suites and specify the conditions below. Keep the inputs and grading the same for the baseline and candidate.
   - Label, model, and reasoning settings for each provider
   - Repetition count, isolation, timeout, cache, and authentication requirements
7. Identify the baseline commit SHA on `main`. List all facets to switch, including partials and any necessary workflow facet references. If a suite needs its own prepare step or environment-variable switches, document the existing procedure.
8. Limit changes to `builtins/en/facets/`, necessary facet references in `builtins/en/workflows/`, and `eval/`. If product code or a new evaluation mechanism is needed, report the reason and stop before implementation. Document the existing runner command for any new registrations and leave the root `package.json` unchanged.
9. Check any design review against the actual files and records before adjusting the plan. If the run records or baseline cannot be verified, identify what is missing.

Record the original evidence, proposed wording, rule location and readers, eval design, comparison procedure, and scope in `takt-prompt-plan.md`.
