# Prompt Quality Evaluations

TAKT's evaluation fixtures cover workflow planning, implementation, tests, review, adjudication, and report handoffs. Most suites use Promptfoo and the same prompt-building code that TAKT uses in production.

## Setup

Install the repository dependencies, build the application, and install the evaluation SDK.

```sh
npm ci
npm run build
npm run eval:prompts:setup
```

The last command installs the SDK version expected by Promptfoo under `eval/node_modules/`, independently of the runtime SDK. The generated dependencies, prompts, work directories, and trial results belong outside Git unless a fixed result is required as a test fixture.

## Local checks

These commands list or prepare suites and exercise their deterministic contracts. They do not run the language models.

```sh
node eval/scripts/run-evals.mjs --list
npm run eval:prompts:prepare -- coding-review
npm run eval:prompts:contracts
```

The preparation script loads selected workflows and steps through the production loaders, expands their facets and instructions, and stores the resulting prompts under `eval/prompts/`. Mutable cases get an isolated work directory under `eval/.work/`. Fixtures supply any reports, earlier responses, or tool outputs that the step should see.

## Suite registration

[`suite-registry.mjs`](suite-registry.mjs) is the source of truth for what runs by default, which credentials an explicit run needs, and which additional targets each suite prepares.

- An `active` suite guards a currently supported behavior.
- A `retained` suite preserves evidence and coverage from an earlier investigation.
- A suite's execution policy states its cost, provider requirements, and eligibility for a default run. Passing an explicit name opts into that suite.

Use a unique YAML filename for each suite. Place a single-step evaluation under `agents/<step>/` and a sequence involving multiple steps or roles under `scenarios/<flow>/`. Keep provider and model matrices inside the suite. Register the suite and its preparation targets, and verify registry integrity with `node --test eval/suite-registry.test.mjs`.

## Model evaluations

The following commands call providers. Run them only with the required credentials and an approved budget.

```sh
npm run eval:prompts
npm run eval:prompts:retained
npm run eval:prompts -- arch cqrs
npm run eval:prompts -- arch --repeat 3
npm run eval:prompts:fix-plan-bounded-proof
```

Run the commands from the repository root. Custom providers resolve work directories and prompt paths in their configuration relative to `eval/`. Promptfoo's built-in SDK providers resolve their work directories relative to the suite YAML. Promptfoo resolves `file://` references relative to that YAML.

Run mutable cases from a fresh fixture for each trial. The `frontend-mediator-coder` provider creates a fresh work copy for each call. Suites that share one mutable work copy cannot supply independent repetitions. Compare baseline and candidate scores using the same fixtures, providers, reasoning effort, case order, and scoring rules. A change to a prompt may invalidate cached responses.

The CLI review wrappers for Codex and OpenCode use an inactivity limit. Their respective overrides are `CODEX_REVIEW_IDLE_TIMEOUT_SECONDS` and `OPENCODE_REVIEW_IDLE_TIMEOUT_SECONDS`. Corresponding elapsed-time limits are documented beside the other providers.

## Comparing prompt changes

Use the [prompt engineering workflow](../.takt/workflows/takt-prompt-engineering.yaml) to examine the original behavior, design the change and evaluation, implement the scoped facet edit, and compare a candidate with a baseline. First establish that the baseline reproduces the target issue. Use separate control cases to check that the change leaves sound behavior intact.

For a direct comparison, build both revisions and use [`scripts/compare-facets.mjs`](scripts/compare-facets.mjs) with the target suite, baseline revision, and changed facet paths. Run without model calls when inspecting the prepared input. Compare results only after you have checked the prompts, model settings, and any present failure markers.

`phase-awareness` compares prompts from the built baseline and current source. Build the baseline first and pass its absolute `dist/` path.

```sh
npm run eval:prompts:phase-awareness -- --red-dist /path/to/baseline/dist
npm run eval:prompts:phase-awareness:smoke -- --red-dist /path/to/baseline/dist
```

The phase-awareness contract tests use local stubs for the providers. The model evaluation collects the input, raw events, final response, and tool evidence from each trial. Score only the behavior for which the fixture supplies evidence.

## Evaluation groups

| Group | What it checks |
| --- | --- |
| Planning and implementation | Requirement closure, test design, and the scope of affected contracts |
| Review and adjudication | Finding coverage, evidence, prior decisions, acceptance, and repair scope |
| Fix planning and verification | Plan boundaries, completion obligations, and proof that a fix works |
| Phase 3 routing | Classification against real workflow rule candidates and current step evidence |
| Manager work split | Scope, order, and authority decisions across 87 scenario inputs |
| Interactive handoffs | Task/topic boundaries, user decisions, and the source of later instructions |
| Reporting | Completion IDs, source locations, preserved decisions, and evidence gaps |
| Integration and external confirmation | What the available evidence establishes about a local result or external dependency |

Read the relevant suite YAML and registry entry for the exact commands, models, and scoring conditions. The registry remains authoritative when a provider or model changes.

## Layout

```text
eval/
  agents/          single-agent suite definitions
  scenarios/       multi-step and conversation suite definitions
  suite-registry.mjs
  scripts/         preparation, execution, and comparison programs
  cases/           tasks, fixtures, and expected evaluation decisions
  asserts/         deterministic metrics and contract tests
  providers/       integration adapters and provider test doubles
  fixtures/        isolated fixture projects and initial reports
  results/         fixed evidence used by regression tests
  prompts/         generated prompts
  .work/           generated trial workspaces
```

## Writing an evaluation

1. State the behavior and decision criterion under test.
2. Build a small fixture with enough source code and evidence to resolve that decision. Use at least one example where the criterion applies and one where it should remain inactive.
3. Ensure the production prompt receives the same categories of input as the real workflow. Keep evaluation-only rubric material out of the model's task input.
4. Use a deterministic assertion for an observable contract. Use a rubric for semantics that vary with wording. Preserve IDs and file paths that are part of the contract rather than requiring incidental headings or phrases.
5. Run the local contract tests. If the task calls for a model comparison, prepare the baseline and candidate separately and preserve the trial evidence.

For checks that exercise reports, place the input reports under `reports-seed/` in the fixture. The preparation script copies them to the corresponding isolated report directory. If the case depends on a specific upstream producer, record its identity and report scope rather than using a similarly named unrelated report.

For historical evidence, keep recorded command receipts and their hashes consistent. A result may claim a successful check only when the recorded invocation and its actual tool output support it. If the provider omits an exit code, report that evidence gap.

## Manager turn-context comparison

Run this model evaluation from the candidate worktree only when provider calls are approved. The example uses a fresh temporary baseline worktree and removes that worktree after evaluation. To retain the manifest or output, copy it to a separate location before cleanup.

```bash
(
  set -eu
  GREEN=$(git rev-parse --show-toplevel)
  MAIN_SHA=$(git -C "$GREEN" rev-parse origin/main)
  TEMP_BASE=$(CDPATH= cd -- "${TMPDIR:-/tmp}" && pwd -P)
  RED_TMP=$(mktemp -d "$TEMP_BASE/takt-manager-turn-context-red.XXXXXX")
  RED="$RED_TMP/worktree"
  cleanup() {
    result=$?
    trap - EXIT HUP INT TERM
    cd "$GREEN" || exit 1
    if [ -f "$RED/.git" ]; then
      git -C "$GREEN" worktree remove --force "$RED" || {
        printf 'Cleanup failed; retained worktree: %s\n' "$RED" >&2
        exit 1
      }
    fi
    rmdir "$RED_TMP" || exit 1
    exit "$result"
  }
  trap cleanup EXIT
  trap 'exit 129' HUP
  trap 'exit 130' INT
  trap 'exit 143' TERM
  node "$GREEN/eval/scripts/prepare-manager-turn-context-red.mjs" "$MAIN_SHA" "$RED"
  npm --prefix "$RED" ci
  npm --prefix "$RED" run build
  npm --prefix "$RED" run eval:prompts:setup
  cd "$RED"
  # Baseline: compare the six recorded source-order cases.
  TAKT_EVAL_MANAGER_PROMPT_MODULE=./manager-turn-context-baseline.mjs \
    node eval/scripts/run-evals.mjs manager-work-split --no-cache --repeat 3 \
    --filter-providers '^(codex-sol-low|claude-opus-5|codex-luna-max|codex-terra-medium)$' \
    --filter-pattern '^en: (tool-cancel-not-human-stop|self-record-not-human-stop|human-wait-x-only|run-report-stop-text|inquiry-answer-wait|human-quotes-review-stop)$'
)
```
