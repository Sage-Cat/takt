# Read current reports and history

After the build `node eval/scenarios/report-history-inputs/run.mjs [model]` execute.

peer-review the result of the arbitration, development-remediation of cycle Use the monitoring input to refer to the internal correction report, InstructionBuilder and runAgent to pass. provider Get the input just before you call it and pass it to the existing read-only model executor. Separate the working directory for each role, and place the information for different collation for each run, only the omitting and history of the current report.

To be successful, both collation information appears in the output of the finished reading command, and the comparison result is now fixed B only hold and, A The completion of the model must be determined as progress. Only self-declaration of the model does not judge it as success.

Perform model execution and auditing sessions in a private temporary area outside the repository HOME / CODEX_HOME Create and verify auth.json Pass only. Personal settings, memory, instructions skills or any environment variables are not inherited. If the preparation of authentication fails, the evaluation will fail and the original HOME So the temporary space will not continue. The temporary space will be deleted in either case of success, failure or interruption.

Git Unmanaged `eval/.results/report-history-inputs/` Create a directory for each run. It is evidence of input, comparison result, execution condition, saved reports and readings that have been converted to public. The path converts to relative paths based on the evaluation results. The response of the model is about collation information, current subject, and progress 4 Save items only. The commands record only works best when finished in the actual command that reads the subject report, and only when the data lines contain data that match information. The output of local instructions, preprocessed model records, and authentication information will not be released. If errors occur, do not store the error text as it is, but record the absence of evidence.

trace of `executedPromptHash` / `executedResponseHash` Were going to have to do that,`promptHash` / `responseHash` and `publication.json` indicates the value of the published object after conversion. The read evidence of the saved report will be displayed in the body after the publication.

If there is an unobjected operation in the combined command, the actually executed read part is`commandExcerpt: true`Then Im going to show off.`exitCodeScope`The end value shown here is the entire recorded command and does not deal with an independent end value. The original command retains only hash.

A test to verify separating and publishing preservation processing without calling a model,`npm run eval:prompts:report-history-inputs:contracts` Ill run it with you.
