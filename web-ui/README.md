# TAKT Web UI

Use the bundled Web UI to talk to Director or Manager, run tasks, and inspect logs and reports.

```sh
takt ui
takt ui --port 4180
takt ui stop
takt ui restart
takt ui restart --port 4180
```

Open `http://127.0.0.1:20525` to start a Director conversation. The interface is experimental. If a Web UI instance already uses the same `TAKT_CONFIG_DIR`, `takt ui` prints its URL and process ID. Use `stop` to shut it down gracefully or `restart` to stop and start it in the current terminal.

## Viewer

Open the legacy Viewer from the bottom of the Director sidebar or go directly to `/viewer`. On narrow screens, open the conversation picker first. Select **Director** in the Viewer header to return to the conversation.

To run a task, choose **Create task** in Viewer, select the working directory and workflow, and describe the task in Chat. Use `/setup` to configure the worktree, task and base branches, and automatic or draft pull requests. Use `/go` to generate execution instructions, then confirm them to run the task. Track progress, live logs, and reports in Tasks and the run workspace. If automatic pull requests are enabled, a successful run commits the changes, pushes the branch, and creates the pull request.

From the run detail, select **Requeue** to rerun a failed task or one that reached its step limit with the same workflow and execution settings.

## Director

Open the Director conversation at `/` or `/director`. Director connects to the daemon under the same `TAKT_CONFIG_DIR`. The first connection starts a resident daemon if one is not running. Use `takt daemon stop` to stop the daemon.

The daemon shares conversations and inquiries between the Web UI and `takt director` or `takt manager`. In **Board**, select a goal to open its Manager conversation and keep the goal in view while switching to Director. **Agents** shows Director and Manager activity as well as current Worker assignments and execution logs. Use **Inbox** to answer inquiries and respond to requests.

## State and credentials

Viewer stores execution records under `TAKT_CONFIG_DIR/state/projects/<stateId>/`. Use separate projects if you run tasks concurrently from Viewer and the CLI. Each `TAKT_CONFIG_DIR` has its own state.

Reference credentials for Web UI MCP servers as `${ENV_VAR}`. Credentials embedded directly in URLs are rejected.
