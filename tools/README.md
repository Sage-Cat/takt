# tools/

TAKT This is a tool used for development and operation.

## token-usage.sh

Counts and shows the amount of token use used for workflow executions.

```bash
./tools/token-usage.sh              # Close 10 Subjects mock(Exclude)
./tools/token-usage.sh --top 20     # Close 20 Subject
./tools/token-usage.sh --csv        # CSV Output
./tools/token-usage.sh --all        # mock/0 We're going to have to have a string that's going to contain the token run
./tools/token-usage.sh /path/to/dir # Scan the specified directory
```

By default `../takt-worktrees/`  `.takt/runs/` Check both.
To calculate the usage amount,`~/.takt/config.yaml` or project `.takt/config.yaml`  `observability.enabled: true`  `observability.usage_events_phase: true` Please set.

CSV Output `persona`  `tags` include columns.`tags`  `|` It's going to be the same thing`persona` or `tags` but different records are aggregated to another line.

Output Example:

```
============================================================================
  TAKT Token Usage Summary
============================================================================
  Total: 7.2B tokens (cached: 6.5B, 91% of input)
  Input: 7.1B  Output: 36.4M  Runs: 45
============================================================================

  2026-06-20  add-provider-base-url  ·································  167.8M
  codex/gpt-5.5  98 calls  cached: 92%
      ai-antipattern-fix (x10)  ·······································  41.4M
      ai-antipattern-review-1st (x18)  ································  15.9M
      arch-review (x6)  ···············································  11.2M
      ...
```

Dependency: `node`, `jq`
