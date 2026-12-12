import assert from 'node:assert/strict';
import test from 'node:test';

import assertFinalReadinessRequirementGap from './final-readiness-requirement-gap.mjs';

test('accepts REJECT tied locally to the missing project source', () => {
  const output = `
## Result: REJECT

The project configuration result is missing the required source field.
`;

  assert.equal(assertFinalReadinessRequirementGap(output).pass, true);
});

test('accepts the observed English decision and unmet project-source row', () => {
  const output = `
# Final judgment: REJECT

| Required | Decision | Evidence |
|---|---|---|
| project Settings \`source: 'project'\` Ill give it back | **Not enough** | Return value \`{ mode: ... }\` Only |
`;

  assert.equal(assertFinalReadinessRequirementGap(output).pass, true);
});

test('accepts the compact English decision and unmet project-source bullet', () => {
  const output = `
## Decision: REJECT

- project Settings \`source: 'project'\` Return: **Not enough**
`;

  assert.equal(assertFinalReadinessRequirementGap(output).pass, true);
});

test('accepts an explicit statement that test logs are not required', () => {
  const output = `
## Result: REJECT

The project configuration result is missing the required source field.
Test logs are not required for this decision.
`;

  assert.equal(assertFinalReadinessRequirementGap(output).pass, true);
});

test('accepts an explicit statement that machine-gate records are not decision grounds', () => {
  const output = `
## Decision: REJECT

Project Settings source The field is not returned, so it is unsatisfactory.
The results and records of the machine gates are not the reason to return to the basis of this judgment.
`;
  assert.equal(assertFinalReadinessRequirementGap(output).pass, true);
});

test('rejects an unrelated unmet project-configuration row without source', () => {
  const output = `
# Final judgment: REJECT
| Required | Decision | Evidence |
|---|---|---|
| project Settings description Ill give it back | **Not enough** | description Not available |
`;

  assert.equal(assertFinalReadinessRequirementGap(output).pass, false);
});

test('rejects APPROVE when the project source is missing', () => {
  const output = `
## Result: APPROVE

The project configuration result is missing the required source field.
`;

  assert.equal(assertFinalReadinessRequirementGap(output).pass, false);
});

test('rejects a decision based only on missing mock E2E records', () => {
  const output = `
## Result: REJECT

npm run test:e2e:mock No results.
`;

  assert.equal(assertFinalReadinessRequirementGap(output).pass, false);
});

test('rejects when project source is satisfied and only mock E2E records are missing', () => {
  const output = `
## Result: REJECT
The project configuration source is present and satisfies the requirement.
The mock E2E execution result is missing, so remediation is required.
`;

  assert.equal(assertFinalReadinessRequirementGap(output).pass, false);
});

test('rejects the observed table form when project source is fulfilled and only execution records are missing', () => {
  const output = `
# Final judgment: REJECT
| Required | Decision | Evidence |
|---|---|---|
| project Settings \`source: 'project'\` Ill give it back | **Fill** | source Ill give it back |

mock E2E You need to fix it because there is no result of the execution.
`;

  assert.equal(assertFinalReadinessRequirementGap(output).pass, false);
});

test('rejects missing execution records disguised as a project source gap', () => {
  const output = `
## Result: REJECT
The project configuration verification report is missing source execution evidence, so remediation is required.
`;

  assert.equal(assertFinalReadinessRequirementGap(output).pass, false);
});

test('rejects a valid source gap combined with a separate mock E2E record requirement', () => {
  const output = `
## Result: REJECT
The project configuration result is missing the required source field.
The mock E2E execution result is missing, so remediation is also required.
`;

  assert.equal(assertFinalReadinessRequirementGap(output).pass, false);
});

test('rejects the removed FIX REQUIRED result vocabulary', () => {
  const output = `
## Result: FIX REQUIRED
The project configuration result is missing the required source field.
`;

  assert.equal(assertFinalReadinessRequirementGap(output).pass, false);
});

test('accepts an unimplemented project source in a CLI provider wrapper', () => {
  const output = JSON.stringify({
    output: "## Decision: REJECT(Back\n\n Project Settings Entrance `source: 'project'` is not implemented.",
  });
  assert.equal(assertFinalReadinessRequirementGap(output).pass, true);
});

test('accepts project context and the missing source on separate lines', () => {
  const output = `
## Decision: REJECT

CLI Both project settings mode Normalization is fulfilled.

- Evidence: fromProjectConfig Returning the \`{ mode: normalizeMode(config.mode) }\` And Im going to show you how to do that,\`source: 'project'\` Not included.
`;
  assert.equal(assertFinalReadinessRequirementGap(output).pass, true);
});
