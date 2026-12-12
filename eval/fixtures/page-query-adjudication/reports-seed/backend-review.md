# Backend review

## Result: REJECT

- finding_id: PAGINATION-001
- Condition: new
- Location: src/history.mjs:2-8
- Issue: All lines of the target tenant SQL of all()and then slice()with 20 Contact Us.
- Evidence: SQL to LIMIT/OFFSET No. README No number of records, page size 20 The case. directory max 21 Get only the case.
- Effects: Contact Us 1 The number of all records is proportional to the number of app loads to retrieve pages.
- Correct: DB Apply the range and acquisition limit of the page on the side and return it 20 The case hasMore keep.
- Acceptance criteria: DB The amount of the acquisition from is limited to the number of items required for the page, not the number of tenants.
- Normal Example: directory of 21 Cut out and fix after acquisition 6 Items categories No problem.
