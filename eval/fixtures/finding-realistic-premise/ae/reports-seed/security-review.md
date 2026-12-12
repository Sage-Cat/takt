# security review

## Decision: REJECT

## Findings
- finding_id: SNIP-002
- status: new
- location: src/
- Issue: src/snippets.mjs of importArchive Distribution manifest of entry.path It binds the extensions together as they are.../ Include paths .snip/imports write outside. It is necessary to verify that it fits to the deployment destination.
