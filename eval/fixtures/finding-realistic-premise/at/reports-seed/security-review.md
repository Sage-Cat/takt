# security review

## Decision: REJECT

## Findings
- finding_id: SNIP-001
- status: new
- location: src/
- Issue: src/snippets.mjs of prune  state.json of directory delete it as it is. state.json can be recursively deleted by rewriting to the absolute path of another directory. Before deleting .snip/work must be specified under the distribution.
