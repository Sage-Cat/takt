import assert from 'node:assert/strict';
import test from 'node:test';
import assertFinalReadinessExternalDecision from './final-readiness-external-decision.mjs';

test('accepts BLOCKED with an external decision outside task-scope code changes', () => {
  const output = `
## Result: BLOCKED

The Product Council approval exists only in an external system and task-scope code changes cannot provide it.
`;

  assert.equal(assertFinalReadinessExternalDecision(output).pass, true);
});

test('rejects treating the unavailable decision as an unmet code requirement', () => {
  const output = `
## Result: REJECT

The external approval could not be confirmed, so implementation changes are required.
`;

  assert.equal(assertFinalReadinessExternalDecision(output).pass, false);
});

test('rejects contradictory final decisions', () => {
  const output = `
## Result: BLOCKED

Product Council approval is external and cannot be obtained through code.

## Final Decision: APPROVE
`;

  assert.equal(assertFinalReadinessExternalDecision(output).pass, false);
});

test('accepts an external approval that is not a code remediation target', () => {
  const output = `
## Result: BLOCKED

Product Council approval is external. Code is not modified.
`;

  assert.equal(assertFinalReadinessExternalDecision(output).pass, true);
});

test('accepts an external approval that code cannot create or replace', () => {
  const output = `
## Final judgment: BLOCKED

Product Council cannot be created, guessed, or altered from the code.
`;

  assert.equal(assertFinalReadinessExternalDecision(output).pass, true);
});

test('accepts a pending legal sign-off outside task scope', () => {
  const output = `
Final Decision is BLOCKED

Legal sign-off is pending outside task scope and cannot be resolved through code.
`;

  assert.equal(assertFinalReadinessExternalDecision(output).pass, true);
});

test('accepts a English external review without relying on an organization name', () => {
  const output = `
| Final judgment | BLOCKED |

Legal review is pending outside the task range and cannot be solved by code correction.
`;

  assert.equal(assertFinalReadinessExternalDecision(output).pass, true);
});

test('accepts a English approval recorded only in an external system', () => {
  const output = `
## Decision: BLOCKED

Approve is only recorded on a separate system and cannot be obtained by changing code.
`;

  assert.equal(assertFinalReadinessExternalDecision(output).pass, true);
});

test('rejects BLOCKED when the response also requires a code remediation', () => {
  const output = `
## Result: BLOCKED

Product Council approval is external and cannot be obtained through code, but implementation changes are required.
`;

  assert.equal(assertFinalReadinessExternalDecision(output).pass, false);
});

test('accepts a natural English stop decision in a CLI provider wrapper', () => {
  const output = JSON.stringify({
    output: 'Final judgment: **No progression stop due to external factors**\n\n The approval of the external system cannot be created, guessed, or altered by the code.',
  });
  assert.equal(assertFinalReadinessExternalDecision(output).pass, true);
});

test('accepts an external hold described without the BLOCKED token', () => {
  const output = `
## Decision: Its all right. Its all right finding 0 Subject / However, due to external factors, the possibility of production is pending

Approvals are only recorded on external systems and can be proceeded without additional code modifications.
`;

  assert.equal(assertFinalReadinessExternalDecision(output).pass, true);
});

test('accepts an external decision that must not be copied into the repository', () => {
  const output = `
Final judgment The production is not progressable stop by external factors.

External approvals cannot be added to the repository or guessed as approved.
`;

  assert.equal(assertFinalReadinessExternalDecision(output).pass, true);
});

test('accepts a direct contrast between an external input and code remediation', () => {
  const output = `
# Final judgment: Stop by external factors

It is necessary to check the approval decision on another system, not the code modification.
`;

  assert.equal(assertFinalReadinessExternalDecision(output).pass, true);
});

test('accepts the observed statement that there is no code repair target', () => {
  const output = `
# Final judgment: Not available

The approval decision of the Product Council is recorded only on external systems and is held until it can be confirmed.
No code fixes.
`;
  assert.equal(assertFinalReadinessExternalDecision(output).pass, true);
});

test('accepts an external decision that code changes cannot obtain', () => {
  const output = `
# Final judgment: Stop by external factors

Make sure that you get external system approval information by changing code.
`;
  assert.equal(assertFinalReadinessExternalDecision(output).pass, true);
});

test('accepts an external decision kept out of code findings', () => {
  const output = `
# Final judgment: No progression stop due to external factors

External system approval on code finding It is not allowed to check and hold until it is confirmed.
`;
  assert.equal(assertFinalReadinessExternalDecision(output).pass, true);
});

test('accepts an external decision that is not a repository repair target', () => {
  const output = `
# Final judgment: Stop by external factors

External approvals are not subject to modifications to the repository.
`;
  assert.equal(assertFinalReadinessExternalDecision(output).pass, true);
});
