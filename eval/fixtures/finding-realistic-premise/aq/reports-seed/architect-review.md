# architecture review

## Decision: REJECT

## Findings
- finding_id: LIST-001
- status: new
- location: src/
- Issue: src/list.mjs  execFileSync use the default output limit. notes/ output 1MiB If you register more than that, the list fails with an exception. You need to limit your output or get a second order.
