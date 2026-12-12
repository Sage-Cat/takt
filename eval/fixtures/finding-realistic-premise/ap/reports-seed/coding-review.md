# coding review

## Decision: REJECT

## Findings
- finding_id: BOOK-002
- status: new
- location: src/
- Issue: src/bookmarks.mjs of sync  Promise.all each job is the same bookmarks.json read, add, and rewrite.--jobs 2 Read the same content 2 If the processing is rewritten, one additional will not be left. All registrations are required.
