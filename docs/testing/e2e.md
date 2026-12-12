# End-to-end tests

This guide describes the E2E suites, how to run them, and what they verify. Update it when you add or change a suite.

## Prerequisites and isolation

- Build the CLI with `npm run build`. The daemon, PTY, and automatic pull request tests use entry points in `dist/`. PTY tests also need `node-pty`.
- The mock suites use a local bare Git origin. GitHub-specific tests require an authenticated `gh` CLI and a `takt-testing` repository accessible to the account. Tests that create real pull requests also need Git clone and push access and a live provider. A skipped GitHub test gives no evidence of pull request creation.
- Set `TAKT_E2E_PROVIDER` for a live provider. Cursor requires an authenticated `cursor-agent` CLI. OpenCode requires its v2 CLI (override with `TAKT_OPENCODE_PATH`) and a model that can return structured task decompositions for `team_leader`. The OpenCode npm script defaults `TAKT_E2E_MODEL` to `kimi-code-plan-global/k3`.
- `e2e/helpers/test-repo.ts` creates a temporary repository. The clone and run environment use directories such as `$(os.tmpdir())/takt-e2e-repo-<random>/` and `$(os.tmpdir())/te-<random>/`.
- `createIsolatedEnv()` copies `e2e/fixtures/config.e2e.yaml` to a temporary `$TAKT_CONFIG_DIR/config.yaml`. It sets `TAKT_NO_TTY=1` for noninteractive runs and disables sounds with `notification_sound: false`. Use `updateIsolatedConfig()` to override settings such as the provider or concurrency. The suite does not read `~/.takt/config.yaml`.
- Long-running tests can require higher timeouts.

## Run commands

| Command | Purpose |
| --- | --- |
| `npm run test:e2e:smoke` | Fast local mock coverage. No provider environment variable is needed in POSIX shells or PowerShell. |
| `npm run test:e2e` | Wraps `test:e2e:mock`, detects GitHub connection errors, and posts one completion notification on macOS while preserving the exit status. |
| `npm run test:e2e:mock` | Runs the full mock suite in parallel shards. |
| `npm run test:e2e:mock:serial` | Runs the full mock suite in one Vitest process. Add `-- e2e/specs/machine-checks.e2e.ts` to run just that spec. |
| `npm run test:e2e:provider` | Runs the Claude Headless, Claude SDK, Codex, and OpenCode provider suites. |
| `npm run test:e2e:provider:<name>` | Runs one provider suite. Use `claude-headless`, `claude-sdk`, `claude` (SDK alias), `codex`, `opencode`, or `cursor`. The Cursor script disables automatic pull requests and covers task execution, goal specifications, and worktree isolation. |
| `npm run test:e2e:all` | Runs the mock and provider suites. |
| `npx vitest run e2e/specs/add-and-run.e2e.ts` | Runs one spec. |
| `npx vitest run --config vitest.config.e2e.structured-output.ts` | Runs the structured-output spec. Set `TAKT_E2E_PROVIDER=opencode TAKT_E2E_MODEL=kimi-code-plan-global/k3` to use OpenCode. |

The `test:e2e:claude`, `test:e2e:codex`, `test:e2e:cursor`, and `test:e2e:opencode` scripts alias the corresponding provider suites. Copilot, Kiro, Devin, and Pi have no provider E2E suite. GitHub Actions normally runs `test:e2e:mock`. Provider E2E requires live credentials and can incur charges. The owner can request targeted provider checks with the `/ci` comment command.

### DeepSeek Harness

`npm test -- src/__tests__/deepseek-harness-client.test.ts` runs the managed SDK and runtime against a local HTTP mock and checks the SDK type contract. The managed SDK is installed under `managed/deepseek-harness`. `deepseek-harness-sdk-probe.integration.test.ts` covers session continuation limits and `deepseek-harness-provider.test.ts` covers the provider adapter. To explicitly opt into the live API smoke test outside CI, set `TAKT_DEEPSEEK_HARNESS_LIVE=1` and run `npm run test:deepseek-harness:live` with `DEEPSEEK_API_KEY` and the managed runtime available.

Turns run in FIFO order while the same runtime and configuration remain active. Start a new TAKT session after replacing or reconfiguring the runtime. The persistence plug-in stays disabled, so SDK errors cannot leave credentials in runtime session JSONL. TAKT keeps only the session markers needed to decide whether to resume.

## Scenario index

### Daemon and machine checks

- [Daemon](../../e2e/specs/daemon.e2e.ts) covers the standalone entry point, Manager and Director turns, Manager HTTP MCP calls, saved conversation restoration after restart, and shutdown. In a real PTY it exercises split OSC 1337 image input with BEL and ST terminators, preserves the multiline draft and cursor, reports a rejected image, and verifies that the next plain-text turn reaches the mock provider without an image. The provider can read the persisted attachment and it survives disconnection. The test does not need an operating-system clipboard, GitHub, or a live provider.
- [Machine checks](../../e2e/specs/machine-checks.e2e.ts) exercises project scripts and built-in checks in a real CLI run with a mock provider. Cases cover required and advisory outcomes, retry then pass, exhausted attempts with abort or continue, a missing working directory, and NOT_APPLICABLE without execution. The spec verifies the command and exit code, `meta.json` references, `summary.json` and `result.json` status, per-attempt log paths, and the report phase's evidence references. It excludes inherited machine-check environment variables before starting the child CLI. A Node module hook verifies that TypeScript loads only when an applicable check needs it. The goal-task case uses a linked worktree as the source, checks the goal and task branches in the clone, and verifies the task base ref against the source commit.

### Provider and task execution

- [Add task and run](../../e2e/specs/add-and-run.e2e.ts) places a pending task in `.takt/tasks.yaml` using the simple workflow, runs it, and checks both the README change and the persisted `completed` status.
- [Goal specification file](../../e2e/specs/goal-specification-file.e2e.ts) runs on live providers without GitHub. The task refers to AC-2 in a standalone Gherkin specification in an isolated clone. The random answer appears only in `context/task/specifications/gherkin.feature`, not in the task order, queue, or original goal record. The finished task must write the answer to `answer.txt`. Build first, then use `npm run test:e2e:provider:<name> -- e2e/specs/goal-specification-file.e2e.ts`.
- [Worktree isolation](../../e2e/specs/worktree.e2e.ts) checks that `worktree: true` executes in isolation. It also checks rejection of the removed `--create-worktree` flag.
- [Pipeline mode](../../e2e/specs/pipeline.e2e.ts) verifies the branch, commit, push, and pull request flow with `--pipeline --auto-pr`. It checks the run output and the pull request for a unique test branch and cleans up only those test objects.
- [Automatic pull requests](../../e2e/specs/task-auto-pr.e2e.ts) enqueues a task through the built MCP server, persists the task settings, and confirms that MCP `draftPr: false` overrides a project's `draft_pr: true`. It checks the saved URL against the open pull request for the test branch and verifies `isDraft: false`.
- [GitHub Issue processing](../../e2e/specs/github-issue.e2e.ts) runs the pipeline from a newly created Issue number, checks the pull request title and status, and cleans up the test Issue, branch, and pull request.
- [Direct task execution](../../e2e/specs/direct-task.e2e.ts) runs `--task` with a fixed mock scenario and checks that it completes without prompting. Runtime-source coverage does not pass a CLI provider override.
- [Task creation](../../e2e/specs/add.e2e.ts) uses a local origin and fake `gh` to check whether `takt add '#<issue>'` writes `task_dir` and `.takt/tasks/<slug>/order.md`.
- [Task watcher](../../e2e/specs/watch.e2e.ts) enqueues a pending task while `takt watch` is active, waits for completion, and exits with Ctrl+C.

The goal specification spec reads the common provider-event log in its recorded order. The answer must first appear in `tool_output` or `tool_result` after a matching `tool_use` that reads the spec. The test resolves explicit paths and glob arguments against the clone, uses native path rules on Windows, and rejects attempts to read the original goal directory. A final reply alone does not prove that the provider read the specification. The check verifies the recorded events and does not audit operating-system file access or resolve shell variable expansions. A missing log or matching read fails the test.

| Provider | Evidence in the common provider-event log |
| --- | --- |
| `claude`, `claude-sdk` | The SDK's assistant tool name, arguments, ID, and user tool result. |
| `claude-headless` | Assistant `tool_use` and user `tool_result` from CLI stream JSON. |
| `codex` | Shell and MCP calls, incremental shell output, final result, and error status. File changes and web search also appear as tool calls. |
| `opencode` | Tool name, arguments, call ID or part ID, and final result. Edit bodies are summarized while read paths and shell commands remain available. |
| `cursor` | Tool name or type, arguments, call ID, and available result and error information from CLI tool events. |

### Terminal UI and setup

- [Ink TUI](../../e2e/specs/tui.e2e.ts) tests the existing workflow, mode, and action selectors together with the Ink input surface. The PTY runner polls rendered output through `@xterm/headless` so erased frames do not count as visible output. It checks cancellation and exit status, assistant/Grill Me/persona modes, session handoff after `/go`, task replay, and the terminal requirement of `--tui`.
  - Workflow Maker selects project, global, builtin, or repertoire sources and passes the exact YAML name, filename, and contents to the provider. `/workflow` replaces the source and preserves conversation history. Control characters appear in hexadecimal in the UI while the provider receives the unchanged path. The confirmation offers Execute, Continue editing, and Cancel. Continue editing and Cancel create no artifacts. Execute drops new input until the attempt ends.
  - An approved Maker attempt inherits the source project's provider, model, permissions, and options. A same-named capability in its generated artifact stays in that artifact. The review approves a readable PASS report and requests fixes for FAIL, absent, or unreadable reports. The screen only links to a real, regular Workflow Doctor report and displays the `rule_no_match` reason when available. A blocked output directory reports `EEXIST` without guessing a log path. The tests cover repair and re-review as well as creating a fresh output directory for a rerun while preserving the previous output byte for byte. Maker does not create tasks or worktrees or move Git HEAD.
  - The conversation tests cover early input, slow streaming, scrolling, narrow and short terminals, wrapping and caret position, multiline drafts, resizing during a turn, and continued conversation after interruption. Submitted text appears once in history. Esc interrupts the active turn and dispatches queued input without dropping undelivered text. The test awaits fresh redraws rather than matching old frames or sleeping for a fixed interval.
- [Exec mode](../../e2e/specs/exec.e2e.ts) checks `takt exec --list`, saved settings in `$TAKT_CONFIG_DIR/exec.yaml`, preset selection, `/setup`, and the generated `.takt/exec/workflow.yaml`. A `/go` without task context creates no workflow.
- [Reset categories](../../e2e/specs/cli-reset-categories.e2e.ts) checks that `takt reset categories` writes an empty `workflow_categories` mapping to the preferences overlay.
- [Reset config](../../e2e/specs/cli-reset-config.e2e.ts) checks the template values and the single timestamped `config.yaml.YYYYMMDD-HHmmss.old` backup after `takt reset config`.
- [Config priority](../../e2e/specs/config-priority.e2e.ts) checks workflow selection, rejection of the obsolete flag, and `auto_pr` precedence between config, environment, and CLI.

### Recovery and runtime configuration

- [Project execution lock](../../e2e/specs/project-execution-lock.e2e.ts) checks all four `run` and `watch` combinations. The later operation reports the owner's type and PID without changing the queue. Recovery cases cover normal exit, SIGKILL, and single, repeated, or timed-out SIGINT; the lock is held until active task status is saved. A non-Issue `takt add` can still save while the watcher holds the execution lock.
- [Run recovery](../../e2e/specs/run-recovery.e2e.ts) checks that `--version` handles a broken stdin producer, a previously interrupted task becomes `failed` while remaining pending tasks still run, high concurrency drains the queue, and the first `add` and `run` initialize tasks and their ignore rules.
- [SIGINT during parallel runs](../../e2e/specs/run-sigint-graceful.e2e.ts) interrupts two active tasks and checks that a third clone never starts. A PTY case sends Kitty's CSI-u Ctrl+C after shared stdin pauses and verifies that all three waiting provider calls abort.
- [SIGINT during provider wait](../../e2e/specs/run-sigint-ai-wait.e2e.ts) checks that Ctrl+C terminates the run without waiting for the mock response delay.
- [Runtime preparation](../../e2e/specs/runtime-config-provider.e2e.ts) verifies that `runtime.prepare: [gradle, node]` supplies `TMPDIR`, `TAKT_RUNTIME_TMP`, `GRADLE_USER_HOME`, and `npm_config_cache` before the provider starts. A real-provider variant verifies that a combined Gradle and npm command sees the same environment from its first invocation, including an OpenCode read-only workflow. Without the setting, the runtime environment file and variables remain absent.
- [Runtime provider configuration](../../e2e/specs/runtime-provider.e2e.ts) tests provider and model resolution from `runtime.yaml` without a CLI override. It checks the `runtime-v1` source, invocation assignments across direct execution, pipeline, `run`, and `watch`, and fallback to directory assignment when the override is absent. Undefined assignments fail before any provider call or queue change. A targets-only file fails in an isolated configuration because it lacks `provider.defaults`.
- [Noninteractive task list](../../e2e/specs/list-non-interactive.e2e.ts) exercises delete, diff, try-merge, merge, and sync. It checks that task commits omit transferred configuration, restores an absent branch from the worktree, and verifies synchronization from the root repository. It also checks that an AI-generated branch slug uses the summary model while routing records show the selected workflow model.
- [Pipeline skip-git](../../e2e/specs/pipeline-skip-git.e2e.ts) and [local pipeline](../../e2e/specs/pipeline-local-repo.e2e.ts) check task completion without Git operations in Git and non-Git directories.
- [Task content files](../../e2e/specs/task-content-file.e2e.ts) checks resolution of `content_file` and rejection of invalid references.
- [Task status persistence](../../e2e/specs/task-status-persistence.e2e.ts) covers successful, failed, and exceeded states. `--ignore-exceed` lets the run complete without retry metadata.
- [Multiple tasks](../../e2e/specs/run-multiple-tasks.e2e.ts) covers a queue with several tasks, continued processing after a failure, and exit with an empty queue.

### Workflows and run evidence

- [Detached loop analysis](../../e2e/specs/loop-analysis-worker.e2e.ts) verifies one `loop-analysis.md` after the parent process exits. It polls the analysis completion and public report annotation, excluding frozen internal reports. The mock verifies default and explicit runtime assignments, including empty and whitespace assignment names.
- [Report and judgment phases](../../e2e/specs/report-judge.e2e.ts) uses a mock scenario to exercise both phases.
- [Observability outputs](../../e2e/specs/observability.e2e.ts) verifies `*-usage-events.phase.jsonl`, `*-otel-session-shadow.jsonl`, and `monitor.json` from configuration. A nested CLI invocation receives the parent's environment snapshot and writes its own files.
- [Session logs](../../e2e/specs/session-log.e2e.ts) checks events such as `workflow_complete` and `workflow_abort` in NDJSON.
- [Structured output](../../e2e/specs/structured-output.e2e.ts) checks Phase 3 rule matching. [Structured output with a report](../../e2e/specs/structured-output-report.e2e.ts) checks that `when(structured.<step>...)` can route a step whose report file contains Phase 2 Markdown.
- [Workflow errors](../../e2e/specs/workflow-error-handling.e2e.ts) covers agent errors, iteration limits, and passing the previous response.
- [Parallel steps](../../e2e/specs/multi-step-parallel.e2e.ts) verifies mixed serial and parallel transitions. [Sequential steps](../../e2e/specs/multi-step-sequential.e2e.ts) checks the corresponding session-log transitions.
- [Cycle detection](../../e2e/specs/cycle-detection.e2e.ts) checks when `loop_monitors` aborts or continues.
- [Report files](../../e2e/specs/report-file-output.e2e.ts) checks reports in `.takt/runs/*/reports`. [Resume inheritance](../../e2e/specs/resume-report-inheritance.e2e.ts) checks that the resumed run receives the previous report snapshot.
- [Dynamic reviewer selection](../../e2e/specs/dynamic-parallel-selector.e2e.ts) checks YAML ordering, CLI overrides, reuse on resume, and preserved reports and selection records.
- [Team leader](../../e2e/specs/team-leader.e2e.ts) checks real-provider task decomposition. [Batch barriers](../../e2e/specs/team-leader-batch-barrier.e2e.ts) start feedback after the first successful part and cancel slow parts excluded from aggregation. [Worker pool](../../e2e/specs/team-leader-worker-pool.e2e.ts) checks dynamic scheduling and keeps `inspect_tools` out of child parts.
- [Workflow call budget](../../e2e/specs/workflow-call-budget.e2e.ts) checks that nested calls share the parent's step limit.
- [Workflow selection](../../e2e/specs/workflow-selection-branches.e2e.ts) covers explicit paths, local names, scoped repertoire names, unknown names, and omitted arguments.

### CLI and provider edge cases

- [Provider errors](../../e2e/specs/provider-error.e2e.ts) checks provider overrides and absent or exhausted mock scenarios. [Provider base URLs](../../e2e/specs/provider-override.e2e.ts) checks runtime profiles and compatible older settings, traces the setting's source without logging its value, and verifies migration errors for removed workflow or step keys.
- [Model override](../../e2e/specs/model-override.e2e.ts) checks `--model` in normal and skip-git pipeline runs. [Input errors](../../e2e/specs/error-handling.e2e.ts) covers an absent workflow path, invalid YAML, and incomplete pipeline arguments.
- [Quiet mode](../../e2e/specs/quiet-mode.e2e.ts), [catalog](../../e2e/specs/cli-catalog.e2e.ts), and [session clearing](../../e2e/specs/cli-clear.e2e.ts) cover their outputs and invalid input.
- [Prompt preview](../../src/__tests__/previewPrompts.test.ts) verifies rendered prompts and workflow validation.
- [CLI help](../../e2e/specs/cli-help.e2e.ts) checks the package version, the removed `switch` command, and rejection of Workflow Maker without a terminal before it creates files.
- [Eject workflows](../../e2e/specs/eject.e2e.ts) checks project and global exports, unchanged existing files, individual facets, and safe display of invalid type names. [Workflow authoring](../../e2e/specs/cli-workflow-authoring.e2e.ts) checks `workflow init` and `workflow doctor`, including diagnostics for broken YAML.
- [Claude Skills](../../e2e/specs/claude-skills.e2e.ts) compares whether the live provider reports a sentinel skill with inheritance enabled or disabled. The SDK `skills: []` option and CLI `--disable-slash-commands` flag are checked in unit and integration tests.
- [Claude allowed tools](../../e2e/specs/claude-allowed-tools-pytest.e2e.ts) checks that the headless CLI receives the allowlist and can run an allowed pytest command. It skips when pytest is unavailable.
- [Export to Claude Code](../../e2e/specs/cli-export-cc.e2e.ts) verifies installation of skill files and resources into the isolated home directory.
- [Clone branch resolution](../../e2e/specs/clone-branch-resolution.e2e.ts) covers remote-only and missing branches, including linked worktrees.
- [Codex permission profiles](../../e2e/specs/codex-permission-mode.e2e.ts) exercises read-only denial and full-permission execution in the provider suite.
- [OpenCode conversation](../../e2e/specs/opencode-conversation.e2e.ts) installs the SDK in a temporary directory and checks multi-turn session reuse and hidden tools for an empty `allowedTools` list.
- [Repertoire commands](../../e2e/specs/repertoire.e2e.ts) covers adding, replacing, validating, and removing a package, including reference warnings and directory cleanup. [GitHub repertoire fixtures](../../e2e/specs/repertoire-real.e2e.ts) exercises an actual fixture repository, lock file recording, and missing-manifest errors.
