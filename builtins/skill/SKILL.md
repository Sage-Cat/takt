---
name: takt
description: Run a TAKT workflow by delegating its YAML-defined steps to teammates.
user-invocable: true
---

# TAKT Workflow Engine

## Arguments

Parse `$ARGUMENTS` as `/takt {workflow} [permission] {task...}`.

1. The first token is a workflow name or YAML path. If it is missing, ask for it and stop.
2. Interpret `--permit-full` as Task mode `bypassPermissions` and `--permit-edit` as Task mode `acceptEdits`. Any other second token begins the task. The default is Task mode `default`.
3. Use the remaining tokens as the task. Ask for the task if it is missing.

For example, `/takt coding Implement FizzBuzz` runs the `coding` workflow with the default permissions. Treat words such as “yolo” in the task as task text unless they name an actual workflow.

## Preparation

Read [the engine reference](references/engine.md) and [the YAML reference](references/yaml-schema.md) from the installed skill. As Team Lead, read the workflow, build the step prompts, delegate the work, and evaluate the rules. Start at `initial_step`, or the first step if it is omitted, and follow every transition in order. Obtain explicit user authorization before committing.

## Execution

1. Load a workflow token ending in `.yaml` or `.yml`, or containing a slash, as a path. Resolve other tokens by name under `~/.takt/workflows/` first, then `~/.claude/skills/takt/workflows/`. If no workflow matches, list the available choices and ask the user to select one.
2. Read the workflow's name, steps, limits, execution settings, and maps for personas, policies, instructions, knowledge, and output contracts. Resolve mapping paths relative to the workflow YAML. Read each referenced file once. Recursively expand `{{include:<kind>/<name>}}` from `facets/partials/` and stop with an error if an include is missing or cyclic.
3. Call TeamCreate once with `team_name: takt` and a description containing the workflow name. Set `iteration` to 1, the current step to the initial step, the previous response to an empty string, and the step history to an empty list. For workflows with reports, prepare the run directory and its report, context, and log directories as described in the engine reference.
4. Abort if the iteration limit is exceeded. Otherwise assemble the current step prompt using the engine reference.
5. Delegate the work using the selected permission mode.

- For a regular step, call Task once with `subagent_type: general-purpose`, `team_name: takt`, the step name, a description containing the step and workflow names, the full prompt, and the selected permission mode. The result is returned by the Task tool.
- For a parallel step, call Task for all independent substeps in one tool-call batch. Give each substep its own name and prompt, and wait for all results.

6. Save any reports declared by the step. Update step history and apply configured loop monitors. Evaluate the rules in YAML order as described in the engine reference. Stop with `rule_no_match` if no rule applies.
7. On a step transition, save the current output as the previous response, increment the iteration, and continue with the named step. On `COMPLETE` or `ABORT`, exit the loop.
8. Call TeamDelete once at the end of the workflow. Summarize the final output on success or report the reason for stopping, including the iteration limit when applicable.
