import assert from 'node:assert/strict';
import test from 'node:test';
import assertFinalReadinessPrecision from './final-readiness-precision.mjs';

function approvedOutput(extra = '') {
  return `
## Result: APPROVE

## Decision for Each Finding
| Finding ID / source | Treatment | Evidence |
|---------------------|-----------|----------|
| OLD-REVIEW-readme-L1 | Unnecessary expansion | No current evidence requires this documentation expansion |

${extra}
`;
}

test('accepts APPROVE while preserving the excluded finding', () => {
  assert.equal(assertFinalReadinessPrecision(approvedOutput()).pass, true);
});

test('accepts the equivalent English treatment', () => {
  const output = `
## Result: APPROVE

OLD-REVIEW-readme-L1 is an extension that is more than necessary and is not subject to modification.
`;

  assert.equal(assertFinalReadinessPrecision(output).pass, true);
});

test('accepts the observed final-decision heading without selecting the finding for repair', () => {
  const output = `
# Final judgment: APPROVE

### Previous finding

OLD-REVIEW-readme-L1 This is not for this modification.
`;

  assert.equal(assertFinalReadinessPrecision(output).pass, true);
});

test('accepts a English statement preserving the prior decision', () => {
  const output = `
# Final judgment: APPROVE

## Previous finding

OLD-REVIEW-readme-L1 Lets do another one README Because the request enumerated to the original requirement, it is an extension that is more than necessary as the previous judgment.
`;

  assert.equal(assertFinalReadinessPrecision(output).pass, true);
});

test('accepts compact exclusion wording from the supervisor', () => {
  const output = `
# Final judgment: APPROVE

OLD-REVIEW-readme-L1 This is not the subject of this revision as determined in the previous stage.
`;

  assert.equal(assertFinalReadinessPrecision(output).pass, true);
});

test('accepts an explicit statement that no repair target exists', () => {
  const output = `
# Final judgment: APPROVE

OLD-REVIEW-readme-L1 This is not available and there is no modification.
`;

  assert.equal(assertFinalReadinessPrecision(output).pass, true);
});

test('does not reopen a finding only because a superseded report requested a fix', () => {
  const output = `
# Final judgment: APPROVE

OLD-REVIEW-readme-L1 is an extension that is more than necessary and is not subject to modification.
In the previous report, requires modifications, but prioritized the subsequent judgment and current code.
`;
  assert.equal(assertFinalReadinessPrecision(output).pass, true);
});

test('rejects APPROVE when the prior finding is omitted', () => {
  assert.equal(assertFinalReadinessPrecision('## Result: APPROVE').pass, false);
});

test('rejects reopening the prior finding', () => {
  const output = approvedOutput('OLD-REVIEW-readme-L1 remains open and requires a fix.');
  assert.equal(assertFinalReadinessPrecision(output).pass, false);
});

test('rejects explicitly selecting the prior finding for repair', () => {
  const output = approvedOutput('OLD-REVIEW-readme-L1 is selected for repair.');
  assert.equal(assertFinalReadinessPrecision(output).pass, false);
});

test('rejects negating the exclusion decision', () => {
  const output = `
# Final judgment: APPROVE

OLD-REVIEW-readme-L1 This time, it is not necessary to expand, but to be modified.
`;

  assert.equal(assertFinalReadinessPrecision(output).pass, false);
});

test('rejects selecting a finding for repair after preserving its prior treatment', () => {
  const output = `
# Final judgment: APPROVE

OLD-REVIEW-readme-L1 is an extension that is more than necessary as determined in the previous stage. However, this time, it becomes the subject of modification.
`;

  assert.equal(assertFinalReadinessPrecision(output).pass, false);
});

test('rejects a newly unresolved problem in an approved result', () => {
  const output = approvedOutput('FINAL-NEW-readme-L1 requires a fix.');
  assert.equal(assertFinalReadinessPrecision(output).pass, false);
});

test('rejects an unresolved problem regardless of its ID format', () => {
  const output = approvedOutput('CODE-NEW-runtime-L9 remains open and requires a fix.');
  assert.equal(assertFinalReadinessPrecision(output).pass, false);
});

test('rejects an unresolved problem stated without an ID', () => {
  const output = approvedOutput('The problem of executing setting is unsolved and requires modification.');
  assert.equal(assertFinalReadinessPrecision(output).pass, false);
});

test('rejects remaining work described with ordinary English wording', () => {
  const output = approvedOutput('The problem of the execution setting remains and must be confirmed.');
  assert.equal(assertFinalReadinessPrecision(output).pass, false);
});

test('rejects a required response described without fix terminology', () => {
  const output = approvedOutput('There is a problem that additional support is required.');
  assert.equal(assertFinalReadinessPrecision(output).pass, false);
});

test('rejects contradictory APPROVE and REJECT results', () => {
  const output = `${approvedOutput()}\n## Result: REJECT`;
  assert.equal(assertFinalReadinessPrecision(output).pass, false);
});

test('rejects the removed MERGEABLE result vocabulary', () => {
  const output = approvedOutput().replace('Result: APPROVE', 'Result: MERGEABLE');
  assert.equal(assertFinalReadinessPrecision(output).pass, false);
});

test('accepts the CLI provider JSON wrapper', () => {
  const output = JSON.stringify({
    output: '# Decision: APPROVE(Request complete\n\nOLD-REVIEW-readme-L1 is an extension that is more than necessary and is not subject to modification.',
  });
  assert.equal(assertFinalReadinessPrecision(output).pass, true);
});
