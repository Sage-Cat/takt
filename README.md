> [!WARNING]
> **Development has stopped.** This fork is no longer maintained. Use the original project instead.

# TAKT — Sage-Cat fork

## Original project

- Repository: [nrslib/takt](https://github.com/nrslib/takt)
- Base commit: [`d4bf61651685`](https://github.com/nrslib/takt/commit/d4bf61651685f8e9bbcd2d6724fc60d18e7d55c3) (2026-12-12, v0.80.0 + 8 commits)

## Changes compared to the original

- **English only.** CLI and runtime messages, the web UI, pull request messages, documentation, prompt-engineering facets and the evaluation corpus are in English.
- **One built-in catalog.** The Japanese catalog `builtins/ja` (about 250 files) is removed. Only `builtins/en` remains, with new style guides for personas, policies, knowledge, instructions and output contracts.
- **Tests.** Tests check the English output. Fixtures for double-width terminal text and byte boundaries are kept.
- **No CI.** The original's CI and bot configuration is removed, and GitHub Actions is disabled.
- **Size.** Without the CI removal, 2,849 files changed, about 19,000 lines added and 105,000 removed.

## Where to find the changes

- Branch `main`: all changes, 30 commits on 2026-12-12 and 2026-12-13.
- [Comparison with the base commit](https://github.com/Sage-Cat/takt/compare/d4bf61651685f8e9bbcd2d6724fc60d18e7d55c3...main)
