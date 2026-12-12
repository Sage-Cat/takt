Measure the selected evals on the baseline and candidate. Record the actual outputs and the grading rationale.

1. Read the suite list, providers, baseline SHA, and files to switch in `takt-prompt-plan.md`. Read the latest classification report. Follow the planned scope and wording.
2. Ensure that edits and builds cannot run concurrently while preparing the input copies. Complete `npm run build` before the comparison, and pass all planned facets and workflow references explicitly.
3. For the standard runner, use `node eval/scripts/compare-facets.mjs --base <confirmed-SHA> --suite <suite> --facet <path> --output-dir <new-output-directory>`. Repeat the suite and facet options as needed. For a dedicated suite, use the existing comparison procedure documented in the plan.

   | Option | When to use it |
   |--------|----------------|
   | Omit the mode | Measure both the baseline and candidate (default) |
   | `--mode green` | Recheck only the candidate with unchanged conditions |
   | `--filter-providers <regex>` | Narrow a measurement while investigating a failure |

4. Use independent executions rather than regrading a cached response. Evals that edit files need a fresh fixture for every attempt. Keep inputs, fixtures, rubrics, and provider settings identical for both sides of the comparison.
5. Read the complete output and grading rationale for every row in the saved result JSON. For failures and errors, use each row's `response.metadata.execution_record` to locate the original provider events, output, and termination reason. For dedicated providers, use their own record path. Review the relevant full records before assigning a cause.
6. Report the following for each case and provider. Keep the output directories from previous measurements available for reference.
   - Baseline, candidate, command, and exit code
   - Result JSON, eval ID, and raw log location
   - Actual behavior and grading rationale
7. Record each workspace and output directory from the manifest, along with the wording and conditions measured. Mark unrun cases or cases missing original records as unverified.

Record each measurement and its evidence in the report specified by the output contract.
