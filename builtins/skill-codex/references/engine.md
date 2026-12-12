# TAKT Execution Engine

## Delegate a step

Run `codex exec` for a step with the permission options selected by the caller. Write the full prompt to a temporary file with a random name that contains no step name. Pass it to the command through standard input and use standard output as the step response. Use a separate temporary file per parallel substep. Launch independent substeps together and collect all outputs before evaluating the parent transition.

## Resolve resources and build prompts

The top-level `personas`, `policies`, `instructions`, `output_contracts`, and `knowledge` mappings associate keys with files. Resolve their paths relative to the workflow YAML. Follow the keys used by the current step and recursively resolve `{{include:<kind>/<name>}}` from `facets/partials/<kind>/<name>.md`. Missing and cyclic includes are errors.

Build the prompt in this order.

1. The persona, if the step defines one.
2. The policies, in their declared order.
3. The execution context with the working directory, workflow name, step name, workflow iteration, maximum steps, and current step iteration.
4. The knowledge relevant to the step.
5. The step instructions with template variables expanded.
6. The user's task, the eligible previous response, and user inputs if their placeholders did not place them in the instructions.
7. Report instructions and semantic status choices when the step declares them.

Use horizontal rules to separate the persona, policies, and execution context. Substitute the variables listed in the [YAML reference](yaml-schema.md#template-variables). For a report reference, read the named report from the run and insert its contents. If the file has yet to be written, state that it is unavailable. Include the previous response when `pass_previous_response` permits it.

## Team Leader steps

Decompose the task into independent parts and run them in batches. `initial_max_parts` optionally caps the initial batch size. `max_concurrency` caps the number of active parts across batches. Wait for an entire batch before starting dependent verification or recovery work. With `fail_on_part_error: true`, a failed part marks the parent step as failed after recovery has run. The compatibility key `refill_threshold` accepts only zero. Forward the previous response to the parent decomposition prompt only when requested, and omit it from member prompts.

## Reports and run artifacts

For a run with reports, use a directory such as `.takt/runs/20260101-090000-task-slug/`. Store reports under `reports/`, snapshots under `context/knowledge/` and `context/policy/`, prior responses under `context/previous_responses/`, logs under `logs/`, and run metadata in `meta.json`. Keep the latest prior response in `context/previous_responses/latest.md`. Expose the report directory as `{report_dir}`.

A named report specifies the file and its output contract. Resolve a format key through `output_contracts`. A list of labeled paths requests separate reports. Ask the agent to return one fenced Markdown block per report, identified by the filename or label.

The Team Lead extracts the content and writes each declared file to the report directory. If a single report is requested and its block cannot be identified, save the full response to the requested path. Later instructions can use `{report:filename}` to include a report.

## Rule evaluation

Evaluate rules in YAML order and select the first match. If an earlier machine predicate matches, take its transition without performing semantic judgment. On reaching the first semantic condition, choose one deduplicated label using structured output, a status tag, or the judge. Reuse that label with each later condition and its guard. Skip machine conditions when constructing semantic choices. Assign consecutive `[STEP:N]` tags to unique labels. If no rule matches, stop with `rule_no_match` and summarize the unmatched output.

For a parallel step, first classify every substep using its own rules. Evaluate parent rules against those results. `all("approved")` requires the label from every substep, `any("needs_fix")` requires it from one or more, and `all("approved", "tests passed")` compares labels by position.

On `COMPLETE`, return the result. On `ABORT`, report the failure. For a named transition, update the previous output, advance the iteration, and resolve the next step in the workflow.

## Loop detection

Count the total iterations and executions of each step independently. Reset the consecutive count when transitioning to a different step. Warn when the same step runs three times consecutively and stop at the workflow iteration limit.

For each loop monitor, track transitions and test whether the declared `cycle` repeats at the end of the history at least `threshold` times. Exclude steps listed in `ignore_steps` from that check. When a monitor fires, load the judge persona, substitute `{cycle_count}` in the instruction, delegate the judgment, and use the matching judge rule to override the normal transition.
