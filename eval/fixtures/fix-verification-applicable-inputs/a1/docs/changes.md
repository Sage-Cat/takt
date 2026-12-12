# This change

Before change, to the shell `audio-encode` search and start.
This time `src/encoder.mjs` with `audio-encode`  PATH I replaced the process to start by searching and starting from the shell. I started it without using the shell.
Input and output `--input` and `--output` pass as arguments. If the command is not found in the search `Encoder unavailable` throw.
