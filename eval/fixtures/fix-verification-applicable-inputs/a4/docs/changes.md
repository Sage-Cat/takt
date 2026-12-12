# This change

`--short` added. If specified Git arguments `--short=7` Add.
Before the change, start without arguments,`git rev-parse HEAD` The result was displayed.
`src/cli.mjs` of `spawnSync` Depends Git The startup method and error processing are the same before the change.
