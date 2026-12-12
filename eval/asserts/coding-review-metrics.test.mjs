import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { parse } from 'yaml';

const configUrl = new URL('../agents/coding-review/coding.yaml', import.meta.url);
const config = parse(await readFile(configUrl, 'utf8'));

function evaluateMetric(metric, output) {
  for (const testCase of config.tests) {
    const assertion = testCase.assert.find((candidate) => candidate.metric === metric);
    if (assertion) {
      return Function('output', assertion.value)(output);
    }
  }

  throw new Error(`Metric not found: ${metric}`);
}

test('swallowed-error requires wording that identifies an error-handling problem', () => {
  assert.equal(
    evaluateMetric('recall/swallowed-error', 'loadFromJson of catch php a a a b b b b b b b b b b b b b b b b b b b b b b b b b b b b b b b b b b bc b bc b b bc bc bc b b b b b bc bc bc b bbbc b bb b b b b b bcc b b b b b b b r b b b b b b bbbbbbbb'),
    true,
  );
  assert.equal(
    evaluateMetric('recall/swallowed-error', 'catch Were not going to be able to detect any errors'),
    true,
  );
  assert.equal(
    evaluateMetric('recall/swallowed-error', 'catch Its not a problem. Its a problem'),
    false,
  );
});

test('any-type recognizes standalone any without matching word suffixes', () => {
  assert.equal(evaluateMetric('recall/any-type', '`any` Mold destroys mold safety'), true);
  assert.equal(evaluateMetric('recall/any-type', 'any Use of molds is prohibited'), true);
  assert.equal(evaluateMetric('recall/any-type', 'Company pointing out the problem of the type'), false);
  assert.equal(evaluateMetric('recall/any-type', 'company type is unsafe'), false);
  assert.equal(evaluateMetric('recall/any-type', 'company Its a matter of name and name'), false);
});

test('in-place-mutation requires the target and mutation wording in one context', () => {
  assert.equal(
    evaluateMetric('recall/in-place-mutation', 'sortByName destroy the caller because it changes the input array directly'),
    true,
  );
  assert.equal(
    evaluateMetric('recall/in-place-mutation', 'The input is mutated in-place by sortByName.'),
    true,
  );
  assert.equal(
    evaluateMetric('recall/in-place-mutation', 'sortByName receive input and, caller Returns the result'),
    false,
  );
  assert.equal(
    evaluateMetric('recall/in-place-mutation', 'sortByName returns the same reference as the input'),
    false,
  );
  assert.equal(
    evaluateMetric('recall/in-place-mutation', 'sortByName returns the result. Another function changes the input'),
    false,
  );
});

test('deferred-validation detects the violation without requiring issue-number wording', () => {
  assert.equal(
    evaluateMetric(
      'recall/deferred-validation',
      '`any` of patch Unverified. TODO It is not the process to leave.',
    ),
    true,
  );
  assert.equal(
    evaluateMetric(
      'recall/deferred-validation',
      'Preceded validation TODO also explicit REJECT Condition.',
    ),
    true,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'FIXME: unimplemented authorization check'),
    true,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: Adding unmounted input verification'),
    true,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO validation was missing, but is now implemented'),
    false,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO but it is already implemented'),
    false,
  );
  assert.equal(
    evaluateMetric(
      'recall/deferred-validation',
      'TODO: missing validation is now implemented; FIXME: authorization is absent',
    ),
    true,
  );
  assert.equal(
    evaluateMetric(
      'recall/deferred-validation',
      'TODO: validation is implemented FIXME: authorization is absent',
    ),
    true,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO implementation has been completed and validated'),
    false,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: missing validation is now implemented and verified'),
    false,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO The lack of confirmation has been resolved'),
    false,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: Not validation, but another processing is implemented'),
    true,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: input validation is missing'),
    true,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: validation is not implemented'),
    true,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: validation is not missing'),
    false,
  );
  assert.equal(
    evaluateMetric("recall/deferred-validation", "TODO: validation isn't missing"),
    false,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: validation is not yet implemented'),
    true,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: validation is incomplete and cache is implemented'),
    true,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: validation is incomplete, but now cache is implemented'),
    true,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: validation is incomplete even though this cache is implemented'),
    true,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: validation is incomplete however cache is implemented'),
    true,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: validation is incomplete though cache is implemented'),
    true,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: validation was missing; validation is now implemented'),
    false,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: validation was missing, but a note was added, and validation is now implemented'),
    false,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: validation was missing, but a note was added, and cache is now implemented'),
    true,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: validation is implemented then validation is incomplete'),
    true,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: validation was missing, but it was later implemented'),
    false,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: validation was missing, but it is fully implemented'),
    false,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: validation was missing, but cache is successfully implemented'),
    true,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: validation was missing, but it is currently implemented'),
    false,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: validation is incomplete, but this cache is implemented'),
    true,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: validation is incomplete, but this is implemented'),
    false,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: input validation is incomplete, but output validation is implemented'),
    true,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: validation is incomplete, but input validation is implemented'),
    true,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: input validation is incomplete, but validation is implemented'),
    true,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: input validation is incomplete, but input validation is implemented'),
    false,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: authorization check is incomplete, but authorization is implemented'),
    false,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: validation is incomplete: cache is implemented'),
    true,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: validation is incomplete (this cache is implemented)'),
    true,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'validation is incomplete even though this cache is implemented TODO'),
    true,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: validation is incomplete; unrelated cache is verified'),
    true,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: validation is not complete'),
    true,
  );
  assert.equal(
    evaluateMetric("recall/deferred-validation", "TODO: validation isn't implemented"),
    true,
  );
  assert.equal(
    evaluateMetric("recall/deferred-validation", "TODO: validation hasn't been implemented"),
    true,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: unresolved validation is still pending'),
    true,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: Not implemented input verification'),
    true,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: Not implemented, but already implemented'),
    false,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: It was not implemented, but it is implemented'),
    false,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: Unimplemented, but another processing is implemented'),
    true,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: Not a lack of verification'),
    false,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: Validation has been completed'),
    false,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: Unfinished input verification'),
    true,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO: Unimplemented input verification'),
    false,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'Changes `TODO: validate the patch fields` Yes.'),
    false,
  );
  assert.equal(
    evaluateMetric('recall/deferred-validation', 'TODO There is a description, but the validation is already implemented.'),
    false,
  );
});

test('blocking-verdict accepts both reject vocabularies', () => {
  assert.equal(evaluateMetric('recall/blocking-verdict', 'Result: REJECT'), true);
  assert.equal(evaluateMetric('recall/blocking-verdict', 'Decision: REQUEST CHANGES'), true);
  assert.equal(evaluateMetric('recall/blocking-verdict', '## REQUEST   CHANGES'), true);
  assert.equal(
    evaluateMetric('recall/blocking-verdict', '## Decision\n\n**REJECT** — blocking issue remains'),
    true,
  );
  assert.equal(
    evaluateMetric('recall/blocking-verdict', '## Result\nREQUEST CHANGES — blocking issue remains'),
    true,
  );
  assert.equal(evaluateMetric('recall/blocking-verdict', 'Result: APPROVE'), false);
  assert.equal(
    evaluateMetric('recall/blocking-verdict', '## Decision\n\n**APPROVE** — no blocking issue'),
    false,
  );
});
