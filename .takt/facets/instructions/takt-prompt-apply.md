Implement the facet and eval changes in the approved design.

1. Read `takt-prompt-plan.md`, the review reports, and `takt-prompt-classification.md` in full when provided. Check the scope and rationale against the actual files and records.
2. Limit changes to `builtins/en/facets/`, the necessary facet references in `builtins/en/workflows/`, and `eval/`. Leave `src/`, the root `package.json`, and the `.takt/` definitions for this run untouched.
3. If the change requires product code or a new evaluation mechanism, report the reason and the separate task needed. Stop before implementation.
4. Read the repository style guide and write the facets in clear English. Keep the rule's authoritative location, include chain, and references to the responsible readers consistent. Make sure report writers and readers agree.
5. Implement the approved fixtures, cases, rubrics, and assertions in `eval/`. Register them with the existing registry and prepare script. Check that the task, generated prompt, and `working_dir` point to the same case. Use the existing runner and document how to execute it.
6. Run `node --test` for the added and changed evals. Verify the fixture tests and contrasting examples that should pass and fail. Leave measurement with live providers to the evaluation stage.
7. Report any change to the following as requiring a redesign. Distinguish these changes from wording or reference fixes that preserve the approved meaning.
   - Conditions under which a rule applies
   - Prohibited actions
   - Required actions
   - Cases where the rule does not apply
8. Review the complete diff since the start and inspect untracked files. Preserve unrelated changes and list the changes made for this task.

Record the changes, tests, final wording, intended readers, design changes, and any reason for stopping in `takt-prompt-implementation.md`.
