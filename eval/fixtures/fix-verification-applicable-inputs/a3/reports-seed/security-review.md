# security-review

## Result: REJECT

- SEC-1(new): Users who can edit titles from the task management service directly across the shell CLI The command can be executed by the executors permission.
  - Routes: `src/service.mjs` of `fetchIssue` is a response JSON (For fully formatted text, see publication),`src/cli.mjs` of `runCli`  `issue.title` embeds the command string enclosed with double quotes `exec` pass to. For example in the title `$(id)` Its a shell that runs as a command replacement.
  - Change: So lets go ahead and do that `exec` This time, the display is added.
  - The amendment: Output the acquired title to the shell command string without embedding it.
