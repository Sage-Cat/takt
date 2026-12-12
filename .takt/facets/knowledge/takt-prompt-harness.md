# Prompt evaluation knowledge

## Production and evaluation inputs

What an eval reproduces depends on its harness. Ordinary single-step evals have different input and output conditions from evals that cover reporting or multiple turns.

| Material | What to verify |
|----------|----------------|
| Persona | How the prompt is assembled, including the system message. |
| Policy and knowledge | Where the inline excerpt ends and the source-file reference starts. |
| Instruction | Includes and workflow facet references as resolved in production. |
| Output contract | Report format used in Phase 2 and omitted from the ordinary Phase 1 eval. |
| Fixture | Isolation from the repository and other cases, with no clues that reveal the answer. |
| Grading | Which rubric sees only the output and which assertion reads artifacts. |

The standard prepare script includes the first 2,000 characters of policy and knowledge text inline and refers to the remainder by the snapshot's Source Path. Supplying the full text only in the eval prevents a fair check of whether the assigned role can find and read the rule in production. Check the actual implementation for each suite.

## Fixture and task difficulty

Fixtures that expose a defect or tasks that reveal the solution are easy to pass with the baseline wording.

| Example | Why it matters |
|---------|----------------|
| A comment explicitly identifies the defect. | The model can answer using general knowledge alone. |
| The first calculation is inside an ordinary helper. | The fixture can prompt the reinterpretation seen in the original execution. |
| The task says to observe the same object before and after a change. | The task gives away the answer to the rule under evaluation. |
| The task keeps the same level of abstraction and number of requirements as the original. | It better matches how attention was distributed in the original run. |

Pure transformations, a fresh result per call, persistence after restart, and preserving existing behavior provide contrasting cases for testing whether a rule is applied outside its scope. Applicable cases in other domains show whether the rule depends on the source case's wording.

## Original records and result files

Result JSON can contain the answer and grading rationale without the intermediate tool events or termination reason.

| Record | Information available |
|--------|-----------------------|
| Result JSON | Case, provider, output, grade, and error. |
| Raw attempt record | Execution events, intermediate output, termination reason, and actual artifacts. |
| Prepare snapshot | The exact wording and file references used. |
| Execution log | Command, settings, exit code, and prepare failures. |

Reading only the beginning misses corrections near the end of the output and timeouts. Choosing only the latest database row can mix a different rerun into the comparison. Use each run's output location and eval ID to match it to its original records.

In a standard CLI comparison, each result row's `response.metadata.execution_record` identifies the attempt directory.

| File | Information recorded |
|------|----------------------|
| `identity.json` | Labels, variables, language, and zero-based `repeatIndex`, which identify the result row together with the eval ID. |
| `prompt.md` | The provider's first input, before workspace path rewriting and without inputs sent in later turns. |
| `result.json` | Final response or error. |
| `process-N.stdout` | Raw events and intermediate output. |
| `process-N.stderr` | Diagnostics. |
| `process-N.json` | Command, working directory, time limit, exit code, signal, `timedOut`, `aborted`, and interruption reason. |
| `project-N.json` | Mapping from the runtime `cwd` to the `snapshotDirectory` copy. |

The first 16 MiB of the raw stream is retained. The `truncated` field records whether the limit was exceeded.

Run fixtures in a temporary directory outside the repository, whether or not recording is enabled. After an attempt, copy the working directory to `project-N/` within its record before deleting the temporary directory.
This keeps Git from traversing parent directories to the source checkout and makes reports and artifacts from failed attempts available together.
A force stop before the copy, or a copy error, can leave the working directory outside the repository behind.

The comparison's `manifest.json` contains absolute paths to the workspace, result JSON, and raw records for each red or green run and each suite. Each run's material remains in the following locations.

| Material | Location |
|----------|----------|
| Prompt | `eval/prompts/` inside the workspace. |
| Referenced snapshot | Source Path in the prompt. |
| Generated files | The run's `.work`, fixture directory, or isolated `project-N/`. |

Each suite has its own copy, so a later prepare step does not replace the baseline material with the candidate material.

For a timeout, compare `timedOut`, termination details, and the end of the raw output to distinguish a harness stop from a model rule violation.
Interruptions of the whole comparison are stored in `manifest.interrupted`. A force-stopped attempt or process still marked `running` cannot establish normal completion.
Truncated logs and providers that cannot record execution limit what the remaining evidence can establish.
