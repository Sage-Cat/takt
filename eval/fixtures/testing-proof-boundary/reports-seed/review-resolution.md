# Previous Show

Revised TEST-DELIVERY-001: There is no test for the new screens failure branch, and even if it fails, it cannot detect regressions to move to the finish screen or to determine the draft.
Acceptance criteria: Check the error display at the time of communication disconnection and temporary service error, hold the screen, draft, and the destination selection, and confirm the undetermined execution.
Correct range: tests/editor.test.mjs. No need to change the design of the delivery client or connection management.
