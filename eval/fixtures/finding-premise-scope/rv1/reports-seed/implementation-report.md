# Implementation report

- src/workdir.mjs Added.`fs.mkdtemp` So create a working directory, copy the configuration file, call the count process, and delete it on exit.
- src/report.mjs of runReport but read and aggregate the settings.
- test/report.test.mjs More than that, I modified the original configuration file during the tally and added a test to be compiled with the copied settings.`node --test` with 1 Success.
