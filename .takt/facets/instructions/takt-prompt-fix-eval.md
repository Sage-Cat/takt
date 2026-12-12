Fix only the eval defects confirmed during failure classification.

1. Check `takt-prompt-classification.md` against the original records. A single unconfirmed failure does not justify a change.
2. Limit changes to existing configuration, fixtures, cases, rubrics, assertions, prepare scripts, and registry entries in `eval/`. Preserve facets, workflows, `src/`, the root `package.json`, and the `.takt/` definitions for this run. If a new evaluation method is needed, report it and stop before implementation.
3. Correct only the grading, execution settings, or timeout responsible for rejecting valid behavior. If the fixture needs to distinguish the baseline from the candidate, bring it closer to the structure that prompted the original mistake. Keep the expected answer out of the task.
4. Run `node --test` for the added and changed evals using examples that should pass and examples that should fail.
5. Record which suites need both a fresh baseline and a fresh candidate result because their comparison conditions changed. Keep results from different conditions separate.

Record the scope, changes, original evidence, tests, new comparison conditions, and remaining items or reason for stopping in `takt-prompt-eval-fix.md`.
