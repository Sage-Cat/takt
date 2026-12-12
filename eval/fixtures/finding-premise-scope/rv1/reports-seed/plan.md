# Task Planning

## Required

| # | Required | Origins |
|---|------|------|
| 1 | Copy the configuration file to the working directory and count it in the copied settings before the collection. If the original configuration file is changed during the collection, the result will not change | Task Instructions |
| 2 | Delete the working directory at the end | Task Instructions |

## Designation

- The working directory `fs.mkdtemp` (Only the performer can read and write).
- Configuration Secret Values`api_token`)does not appear in the working directory.

## Implementation

src/workdir.mjs to create, delete, and copy the settings, src/report.mjs Use it.
