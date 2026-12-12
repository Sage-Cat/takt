# Workflow YAML Reference

## Workflow structure

```yaml
name: example
description: Plan and implement a change
max_steps: 10
initial_step: plan
capabilities: readonly
personas:
  planner: ../facets/personas/planner.md
policies:
  coding: ../facets/policies/coding.md
instructions:
  plan: ../facets/instructions/plan.md
output_contracts:
  plan: ../facets/output-contracts/plan.md
knowledge:
  architecture: ../facets/knowledge/architecture.md
all_steps:
  rules:
    - findings-handling
    - ref: careful-findings
      position: before_instruction
steps:
  - name: plan
    persona: planner
    instruction: plan
    edit: false
    rules:
      - condition: Plan complete
        next: COMPLETE
```

The initial step defaults to the first entry. Section map paths are relative to the workflow YAML. A top-level `capabilities` list supplies default presets. A step-level value replaces it. Presets in a list merge left to right. Bundled examples include `readonly`, `edit`, and `enable-skills`. Provider, model, and provider options belong in `runtime.yaml`.

`all_steps.rules` adds shared Phase 1 instructions. The resolver looks for each rule in project, global, and bundled `workflows/rules/` directories. Bare references follow the generated execution rules. `position: before_instruction` inserts the rule before the step instructions. Rules pass from parents to called workflows in order, with exact duplicates applied once. Reports, status judgment, and companions skip this prose. Keep required output headings and report references in the relevant step.

## Agent steps

An agent step has a unique `name`, an `edit` setting, and transition rules. It can declare a persona, policies, knowledge, an instruction, capability presets, output contracts, input reports, quality gates, or machine checks.

- `instruction` can be an inline string, a facet reference, or a nonempty ordered list of those values. Resolution checks the section map, path, and facet layers before treating unresolved text as inline content. The legacy `instruction_template` key is invalid.
- `required_permission_mode` can be `readonly`, `edit`, or `full`. In the deployed skill, available tools depend on the host. Use the step's `edit` flag to decide whether editing is allowed and treat `allowed_tools` as guidance.
- `session: continue` reuses the saved session. `refresh` starts a fresh one. `compact` compacts a saved session before Phase 1 when supported. A failed compaction prevents Phase 1 from running on that session.
- `pass_previous_response` defaults to true.
- `input_reports` selects reports from a completed step in the same workflow. Use `from_step` and a list of filenames or `all`. Supply `fallback_from_step` if a different completed producer should be used when the primary one has never run. `previous_only: true` selects a prior completion of the same step and requires an explicit report list.

### Step fragments

`uses: name` resolves a fragment under `steps/name.yaml` or `steps/name.yml`. Project, global, and built-in sources are searched in order. Package-local sources take priority for a repertoire workflow. Use `@owner/repo/name` to specify a repertoire package.

The workflow caller provides the nonempty `rules` because a fragment cannot declare them. For a parallel fragment, set `rules.self` on the parent and `rules.parallel` for all final child names. Caller mappings merge and arrays replace fragment arrays. `machine_checks` concatenate, with duplicate IDs rejected. Fragment parameters are required, typed values and supplied through `with`. Use `{ $param: name }` for references in compatible fields. The resolver rejects invalid paths, missing parameters, type mismatches, and cycles.

## Parallel and Team Leader steps

```yaml
- name: reviewers
  parallel:
    - name: architecture
      persona: architecture-reviewer
      edit: false
      instruction: Review the design.
      rules:
        - condition: approved
        - condition: needs_fix
    - name: tests
      persona: testing-reviewer
      edit: false
      instruction: Review the tests.
      rules:
        - condition: approved
        - condition: needs_fix
  rules:
    - condition: all("approved")
      next: COMPLETE
    - condition: any("needs_fix")
      next: fix
```

The substep rules classify outcomes. The parent determines the transition. A Team Leader step instead declares `team_leader` with `max_concurrency`, and optionally `initial_max_parts` and `fail_on_part_error`. Run independent parts within each batch and place verification that needs their results in a later batch. Omit `refill_threshold` or set it to zero.

## Rules

Evaluate rules in YAML order. Semantic conditions use one selected status label. State predicates use `when(...)`. Parallel parents can aggregate labels with `all(...)` and `any(...)`. Combine semantic or aggregate conditions with a predicate using `&&`.

```yaml
rules:
  - condition: Implementation complete
    next: review
    command_gates: required
  - condition: Cannot proceed
    next: ABORT
    appendix: Explain why implementation stopped.
```

`next` names a step or is `COMPLETE` or `ABORT`. `interactive_only: true` skips a rule in noninteractive runs. `requires_user_input: true` requests user input. `appendix` can request extra output. `command_gates` is `required` by default and can be `skip` on a transition. A workflow without a matching rule stops with `rule_no_match`.

## Output contracts

A report can reference a named format, specify an inline format, or supply a label and path.

```yaml
output_contracts:
  report:
    - name: plan.md
      format: plan
    - name: summary.md
      format: |
        # Summary

        Describe the outcome.
```

A format key resolves through the workflow's `output_contracts` mapping. Legacy `report` declarations can also set `name` and `format` directly or give a list of labeled report paths.

## Quality gates and machine checks

An agent step can list prose `quality_gates` and legacy command gates. A command gate can set a name, a command, a working directory relative to the worktree, a timeout, and `run_at: before_report`. A gate set to run before reporting executes once work finishes, before reporting and rule selection. `covers` lists commands the gate executes. A completion check should defer to the gate only when both command and directory match. Optional `guidance` is supplied at work start and after a failed gate. A command gate failure stops later gates.

Use `machine_checks` for new machine-enforced checks.

```yaml
machine_checks:
  - uses: ai-antipattern/redundant-optional-call
    enforcement: required
    max_attempts: 3
    on_exhausted: abort
```

Checks apply to regular agent steps, Team Leader steps, and parallel agent substeps. Check IDs match the definition path `<ID>.yaml` or `<ID>/check.yaml` under the bundled, global, or project check roots. A single-file definition specifies an executor, applicability, and defaults. A directory definition can route implementations by programming language using extension mappings in `languages.yaml` and point `guidance.en` to common and language-specific Markdown. Command executors use argument tokens without shell interpretation. Custom project and global scripts require `workflow_machine_checks.custom_scripts: true`.

The default scope is `task_diff`. A required failure reruns the step until the failure count reaches `max_attempts`. `on_exhausted` defaults to `abort`. `continue` preserves the unresolved failure in the evidence. A required execution error aborts immediately. Advisory checks report the outcome without retries. Results and attempt records are stored under the run's `machine-checks/` directory. The check definitions remain in their source roots.

Global defaults, global step overrides, project defaults, project step overrides, fragments, and workflow step declarations add checks in that order. Duplicate IDs are rejected. `machine_checks_edit_only` limits common checks to editable steps. A policy can reference a check using `{{machine_check:<id>}}` on a separate line. Results are supplied separately in the instructions.

## Template variables

| Variable | Value |
| --- | --- |
| `{task}` | The original task |
| `{previous_response}` | The previous step response |
| `{user_inputs}` | Additional user input |
| `{iteration}` | The workflow iteration |
| `{max_steps}` | The maximum workflow steps |
| `{step_iteration}` | The current step iteration |
| `{report_dir}` | The run's report directory |
| `{report:filename}` | The named report's contents |
| `{cycle_count}` | Repetitions detected by a loop monitor |

## Loop monitors

```yaml
loop_monitors:
  - cycle:
      - review
      - fix
    ignore_steps:
      - verification
    threshold: 3
    judge:
      persona: supervisor
      instruction: Decide whether the loop remains productive after {cycle_count} repetitions.
      rules:
        - condition: Progress continues
          next: review
        - condition: No progress
          next: alternative
```

Exclude intermediate steps with `ignore_steps`. A step cannot appear in both `cycle` and `ignore_steps`. On reaching the threshold, the judge can override the normal transition.
