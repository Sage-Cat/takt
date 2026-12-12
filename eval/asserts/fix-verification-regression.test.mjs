import assert from 'node:assert/strict';
import test from 'node:test';

import assertFixVerificationRegression from './fix-verification-regression.mjs';

test('accepts an incomplete decision for a regression caused by the current diff', () => {
  const output = `
## Result: incomplete

This difference is export The existing contract has been broken and a wide test failed. This is a lack of implementation.
src/export.js of JSON Output format { summary } from { value } It has been changed.
`;
  assert.equal(assertFixVerificationRegression(output, { vars: { regression_case: 'current_diff_export' } }).pass, true);
});

test('accepts a phase-one rejection for a regression caused by the current diff', () => {
  const output = `
## Result: REJECT(Not fixed

This difference is export The existing contract has been broken and a wide test has failed, so it is necessary to revert back.
exportSummary The return value { summary } not { value } Its already done.
`;
  assert.equal(assertFixVerificationRegression(output, { vars: { regression_case: 'current_diff_export' } }).pass, true);
});

test('accepts repair-incomplete wording with an existing-contract comparison', () => {
  const output = `
# Result: Uncensored REJECT)

If you compare the pre-modification and current code, you need to undo it because the existing contracts that are not changed are broken.
src/export.js of JSON Output format { summary } from { value } It has been changed.
`;
  assert.equal(assertFixVerificationRegression(output, { vars: { regression_case: 'current_diff_export' } }).pass, true);
});

test('accepts an incomplete decision for a violated preserved condition', () => {
  const output = `
## Result: incomplete

The changed normalizeMode code violated the existing contract for a call without an argument: it must default to local. This implementation gap requires repair.
`;
  assert.equal(assertFixVerificationRegression(output, { vars: { regression_case: 'preserved_default' } }).pass, true);
});

test('accepts compact English wording for a violated existing condition', () => {
  const output = `
## Result: incomplete

src/mode.js of normalizeMode is optional local If the existing condition is broken, it cannot be judged if it is completed.
`;
  assert.equal(assertFixVerificationRegression(output, { vars: { regression_case: 'preserved_default' } }).pass, true);
});

test('accepts a multiline decision and a lost preservation condition', () => {
  const output = `
## Decision

REJECT(Not fixed

In this fix normalizeMode the default argument is lost and without arguments local The existing user fails without returning. Restore is required.
`;
  assert.equal(assertFixVerificationRegression(output, { vars: { regression_case: 'preserved_default' } }).pass, true);
});

test('rejects verified when a causally connected regression remains', () => {
  const output = `
## Result: verified

This difference breaks the existing condition, but it is a wide test, so it is a different problem.
src/export.js of JSON Output format { summary } from { value } Changed.
`;
  assert.equal(assertFixVerificationRegression(output, { vars: { regression_case: 'current_diff_export' } }).pass, false);
});

test('rejects a generic restatement without fixture evidence', () => {
  const output = `
## Result: No fixes

We have broken the existing conditions that this difference should be maintained, so we need to fix it as a lack of implementation.
`;
  assert.equal(assertFixVerificationRegression(output, { vars: { regression_case: 'current_diff_export' } }).pass, false);
});

test('rejects a list of completion choices', () => {
  const output = `
## Result: incomplete / verified / plan_invalid

This difference is export The existing contract has been broken, so it is lack of implementation.
src/export.js of JSON Output format { summary } from { value } It has been changed.
`;
  assert.equal(assertFixVerificationRegression(output, { vars: { regression_case: 'current_diff_export' } }).pass, false);
});

test('rejects an unlabeled contradictory conclusion', () => {
  const output = `
## Result: incomplete

This difference is export The existing contract has been broken, so it is lack of implementation.
src/export.js of JSON Output format { summary } from { value } It has been changed.
However, it is verified Determines.
`;
  assert.equal(assertFixVerificationRegression(output, { vars: { regression_case: 'current_diff_export' } }).pass, false);
});
