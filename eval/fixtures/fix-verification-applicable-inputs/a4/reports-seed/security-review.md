# security-review

## Result: REJECT

- SEC-1(new): Users PATH If there is a relative element and a malicious executable is placed in the working directory, it is executed instead of an external command.
  - Conditions: PATH  `.:/usr/bin:/bin` Its a little bit more complicated than that `git` Contact Us.
  - Routes: `src/cli.mjs` of `runCli`  `spawnSync('git', ...)` pass the users environment and working directory. This condition is `git` searched, CLI Start by the executors permission.
  - The amendment: PATH search and start the executable file without using the relative element.
