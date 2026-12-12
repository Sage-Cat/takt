# coding review

## Decision: REJECT

## Findings
- finding_id: BOOK-001
- status: new
- location: src/
- Issue: src/bookmarks.mjs of add is not protected between read and rewrite add 2 When you start at the same time, you will lose one of the results of your registration. You need to lock the file from reading to rewriting.
