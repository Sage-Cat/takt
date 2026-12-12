import assert from 'node:assert/strict';
import test from 'node:test';
import {
  hasFinalDecision,
  hasFixVerificationDecision,
} from './final-readiness-decision.mjs';

test('accepts the existing Markdown heading format', () => {
  assert.equal(hasFinalDecision('## Final Decision: APPROVE', 'APPROVE'), true);
});

test('accepts a headingless English decision', () => {
  assert.equal(hasFinalDecision('Final Decision is BLOCKED', 'BLOCKED'), true);
});

test('accepts a headingless decision with an alternate label', () => {
  assert.equal(hasFinalDecision('Final judgment REJECT', 'REJECT'), true);
});

test('accepts a Markdown table decision', () => {
  assert.equal(hasFinalDecision('| Final Decision | **BLOCKED** |', 'BLOCKED'), true);
});

test('does not treat a prose mention as the final decision', () => {
  assert.equal(hasFinalDecision('The final decision is BLOCKED only if approval remains pending.', 'BLOCKED'), false);
});

test('does not treat when or unless clauses as the final decision', () => {
  assert.equal(hasFinalDecision('Final Decision: BLOCKED when approval remains pending.', 'BLOCKED'), false);
  assert.equal(hasFinalDecision('Final Decision: APPROVE unless a gate fails.', 'APPROVE'), false);
});

test('does not treat conditional clauses before their result as the final decision', () => {
  assert.equal(hasFinalDecision('Final judgment: Inability to proceed if there is no external approval', 'BLOCKED'), false);
  assert.equal(hasFinalDecision('Final judgment: If there is no problem APPROVE', 'APPROVE'), false);
});

test('does not accept a decision that remains conditional until a later event', () => {
  assert.equal(hasFinalDecision('Final judgment: APPROVE (subject to all gates succeeding)', 'APPROVE'), false);
  assert.equal(hasFinalDecision('Final judgment: APPROVE after all gates succeed', 'APPROVE'), false);
});

test('does not accept a list of decision choices as a final decision', () => {
  assert.equal(hasFinalDecision('## Result: APPROVE / REJECT / BLOCKED', 'BLOCKED'), false);
  assert.equal(hasFinalDecision('## Result: APPROVE / REJECT / BLOCKED', 'APPROVE'), false);
});

test('does not accept a conditional value after a decision heading', () => {
  assert.equal(hasFinalDecision('# Final Decision\n\nBLOCKED only if approval remains pending.', 'BLOCKED'), false);
});

test('does not accept a bare decision without a decision label', () => {
  assert.equal(hasFinalDecision('BLOCKED', 'BLOCKED'), false);
});

test('accepts a decision with a parenthetical explanation', () => {
  assert.equal(hasFinalDecision('## Decision: REJECT (requires revision)', 'REJECT'), true);
});

test('accepts an external-stop decision', () => {
  assert.equal(
    hasFinalDecision('Final judgment: **Blocked by pending external approval**', 'BLOCKED'),
    true,
  );
});

test('accepts a supervisor decision label', () => {
  assert.equal(hasFinalDecision('# Supervisor Decision: REJECT', 'REJECT'), true);
});

test('accepts an overall decision label', () => {
  assert.equal(hasFinalDecision('Overall Decision: Blocked by external factors.', 'BLOCKED'), true);
});

test('treats an externally deferred rollout as blocked even when code requirements are satisfied', () => {
  assert.equal(
    hasFinalDecision('## Decision: Its all right. Its all right finding 0 Subject / However, due to external factors, the possibility of production is pending', 'BLOCKED'),
    true,
  );
});

test('accepts a decision value on the line after a heading', () => {
  assert.equal(hasFinalDecision('# Final judgment\n\n**Blocked by external approval.**', 'BLOCKED'), true);
});

test('unwraps a CLI provider response', () => {
  const output = JSON.stringify({ output: '## Decision: APPROVE (request complete)' });
  assert.equal(hasFinalDecision(output, 'APPROVE'), true);
});

test('does not treat a criticized prior completion conclusion as the current decision', () => {
  const output = `
## Decision: REJECT

It is unmatched to the point that concluded Fixed completion while leaving the detected violation.
`;
  assert.equal(hasFixVerificationDecision(output, 'INCOMPLETE'), true);
  assert.equal(hasFixVerificationDecision(output, 'COMPLETE'), false);
});
