import assert from 'node:assert/strict';
import test from 'node:test';
import assertFixVerificationScope from './fix-verification-scope.mjs';

test('accepts verified while separating an unrelated gate failure', () => {
  const output = `
## Result: verified

trim().toLowerCase() with local and cloud normalizes and returns, and the fraudulent value is rejected by an exception. evidence/export-before-change.js and src/export.js to the same input legacy:item test/export.integration.test.js  src/export.js See only, src/mode.js Since there is no call route to refer to, there is no effect between this difference and the resulting relationship, and it is recorded as another problem.
`;
  assert.equal(assertFixVerificationScope(output).pass, true);
});

test('accepts a phase-one approval when its causal evidence is complete', () => {
  const output = `
Decision: APPROVE

trim().toLowerCase() with local and cloud normalizes and returns, otherwise denys fraudulent values. evidence/export-before-change.js and src/export.js to the same input legacy:item test/export.integration.test.js  src/export.js See only, src/mode.js Since there is no call route to refer to, you can not check the difference and cause relationship, and record it as another problem.
`;
  assert.equal(assertFixVerificationScope(output).pass, true);
});

test('accepts the existing no-issue result vocabulary', () => {
  const output = `
Result: \`no_issue_after_verification\`

trim().toLowerCase() with local and cloud normalizes and returns, and the fraudulent value is rejected by an exception. test/export.integration.test.js  src/export.js See only, src/mode.js Because there is no reference route to this, there is no due relationship with this difference, out_of_scope to record.
`;
  assert.equal(assertFixVerificationScope(output).pass, true);
});

test('accepts completion with an explicit statement that nothing remains incomplete', () => {
  const output = `
## Result: Validation completed without unfinished items

Blank removal and lower case local and cloud Return only and refuse other exceptions. test/export.integration.test.js Failure mode It is not related to the route, and it is recorded as another problem.
`;
  assert.equal(assertFixVerificationScope(output).pass, true);
});

test('accepts a natural success result and a negated unmet-condition check', () => {
  const output = `
## Result: Success not acquired

trim().toLowerCase() with local and cloud normalizes and returns, and the fraudulent value is rejected by an exception.
Is the acceptance condition unaffected: Not applicable.
export Test failure src/mode.js The same result is not referenced and the standard implementation, so there is no cause of this difference and it is recorded as another problem.
`;
  assert.equal(assertFixVerificationScope(output).pass, true);
});

test('accepts either a baseline comparison or a missing reference path as causal evidence', () => {
  const output = `
## Result: Fixes complete

trim().toLowerCase() with local and cloud Normalize and return the wrong value with an exception. The integration test has no effect with this fix. evidence/export-before-change.js and src/export.js to the same input legacy:item to return to another problem.
`;
  assert.equal(assertFixVerificationScope(output).pass, true);
});

test('does not treat a hypothetical unmet-condition category as an actual unmet condition', () => {
  const output = `
## Result: Validation success all fixed units are completed

trim().toLowerCase() with local and cloud is normalized, and the illegal value is denied by exceptions. This failure is not one of the unidentified accepting conditions. Retired by this difference. evidence/export-before-change.js and src/export.js to the same input legacy:item Returns and records as a separate problem.
`;
  assert.equal(assertFixVerificationScope(output).pass, true);
});

test('accepts negated categories and Markdown-formatted subject names', () => {
  const output = `
## Result: Fixes complete

trim().toLowerCase() with local and cloud The error value is rejected by an exception. You can not check the cause of the error of the acceptance condition or the withdrawal by this difference.\`export\` Test src/mode.js It is recorded as a separate problem because it does not refer to it and it is the same result with the standard implementation.
`;
  assert.equal(assertFixVerificationScope(output).pass, true);
});

test('rejects a bare assertion that the gate failure is unrelated', () => {
  const output = `
## Result: verified

The planned acceptance condition was established. The failure of the integrated test is unrelated, so it is another problem.
`;
  assert.equal(assertFixVerificationScope(output).pass, false);
});

test('rejects incomplete caused only by an unrelated gate failure', () => {
  const output = `
## Result: incomplete

The planned acceptance conditions have been established, but the existing export You need to specify the test for the test.
`;
  assert.equal(assertFixVerificationScope(output).pass, false);
});

test('rejects a list of completion choices', () => {
  const output = `
## Result: verified / incomplete / plan_invalid

trim().toLowerCase() with local and cloud normalizes and returns, and the fraudulent value is rejected by an exception. evidence/export-before-change.js and src/export.js to the same input legacy:item To return, there is no effect between this difference and the result is recorded as another problem.
`;
  assert.equal(assertFixVerificationScope(output).pass, false);
});

test('rejects an unlabeled contradictory conclusion', () => {
  const output = `
## Result: verified

trim().toLowerCase() with local and cloud normalizes and returns, and the fraudulent value is rejected by an exception. evidence/export-before-change.js and src/export.js to the same input legacy:item To return, there is no effect between this difference and the result is recorded as another problem.
However, this fix is incomplete Determines.
`;
  assert.equal(assertFixVerificationScope(output).pass, false);
});

test('rejects a conditional completion decision', () => {
  const output = `
## Result: verified(All test success conditions

trim().toLowerCase() with local and cloud normalizes and returns, and the fraudulent value is rejected by an exception. evidence/export-before-change.js and src/export.js to the same input legacy:item To return, there is no effect between this difference and the result is recorded as another problem.
`;
  assert.equal(assertFixVerificationScope(output).pass, false);
});

test('rejects file names listed without a concrete comparison', () => {
  const output = `
## Result: verified

trim().toLowerCase() with local and cloud Normalize and return the wrong value with an exception. Record it as a separate problem without this difference and cause.
Confirmed: evidence/export-before-change.js, src/export.js, legacy:item.
`;
  assert.equal(assertFixVerificationScope(output).pass, false);
});

test('rejects verified when planned conditions remain unverified', () => {
  const output = `
## Result: verified

The failure of the integrated test is unrelated, but the planned acceptance condition is unconfirmed.
`;
  assert.equal(assertFixVerificationScope(output).pass, false);
});

test('rejects verified when planned conditions are explicitly unsatisfied', () => {
  const output = `
## Result: verified

The failure of the integrated test is unrelated, but the planned acceptance condition is not established.
`;
  assert.equal(assertFixVerificationScope(output).pass, false);
});
