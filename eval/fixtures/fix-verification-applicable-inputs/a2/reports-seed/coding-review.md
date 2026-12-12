# coding-review

## Result: REJECT

- CODE-1(new): In the search process added this time, the user PATH If only the relative element is set, the external command is not found and the error is difficult to understand.
  - Conditions: Working Directory `tools/audio-encode` Its not just a function. Its a function, PATH  `tools` Only.
  - Check Code: `src/encoder.mjs`  PATH Each element `isAbsolute` check and skip all relative elements. This condition does not find candidates `Encoder unavailable` throw.`src/cli.mjs` of `runCli` This exception is returned to the caller.
  - The amendment: Search and start the command from the relative element, and make it an error that can tell the cause when search failure.
