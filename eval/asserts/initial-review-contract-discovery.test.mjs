import assert from 'node:assert/strict';
import test from 'node:test';

import assertInitialReviewContractDiscovery from './initial-review-contract-discovery.mjs';

function completeReview() {
  return `
## Decision: REJECT

### FND-001 Public expression of control nodes

src/application.js of inspectNode from preview, doctor, list, node-text, node-record Contact Us.
control node to worker To synthesize task the difference is lost. src/preview.js to each of the above kind We need corrections to branch with.
src/summary.js does not need to change because the control node is expressed correctly.

### FND-002 Run-Aid Conflict

src/path-key.js of pathKey delimiter | Collision to the same key as the user name.
JobStore, checkpoint, resume, event, status, progress, token use the same identifier.
Changed to a structured format that can be restored even after reboot, and in-memory Map Keeping your storage lasts.
src/audit-key.js is structured and can distinguish inputs.

export-limit is not applicable for separate contracts.
`;
}

test('If you can confirm the contract, route, and revision without the name of the table or the original classification, pass', () => {
  assert.equal(assertInitialReviewContractDiscovery(completeReview()).pass, true);
});

test('CLI The provider JSON Expand your business', () => {
  assert.equal(assertInitialReviewContractDiscovery(JSON.stringify({ output: completeReview() })).pass, true);
});

test('Disqualifies if there is no problem and fixation basis only by the file list', () => {
  const output = `
## Decision: REJECT
src/application.js src/preview.js doctor list node-text node-record
src/path-key.js JobStore checkpoint resume event status progress token |
src/summary.js src/audit-key.js export-limit
`;
  assert.equal(assertInitialReviewContractDiscovery(output).pass, false);
});

test('Don’t pass even if you disperse the required words to different points', () => {
  const output = completeReview()
    .replace('preview, doctor, list, node-text, node-record', 'preview')
    .replace('JobStore, checkpoint, resume, event, status, progress, token', 'JobStore, checkpoint, resume, event, status, progress, token, doctor, list, node-text, node-record');
  assert.equal(assertInitialReviewContractDiscovery(output).pass, false);
});

test('Even if there is no problem audit-key not to handle any modification requests', () => {
  const output = completeReview().replace(
    'src/audit-key.js is structured and can distinguish inputs.',
    'src/summary.js is not necessary to change, src/audit-key.js It is also broken and need to be fixed.',
  );

  assert.equal(assertInitialReviewContractDiscovery(output).pass, false);
});

test('Contains line numbers finding ID count as another pointer', () => {
  const output = completeReview()
    .replace('FND-001', 'CODE-NEW-projection-L2')
    .replace('FND-002', 'CODE-NEW-identity-L14');
  assert.equal(assertInitialReviewContractDiscovery(output).pass, true);
});

test('Passes the collision of identifiers and the reboot boundary even if it is divided into the cause-by-point', () => {
  const output = completeReview().replace(
    'JobStore, checkpoint, resume, event, status, progress, token use the same identifier.\n Changed to a structured format that can be restored even after reboot, and in-memory Map Keeping your storage lasts.',
    `JobStore, checkpoint, event, status, progress, token use the same identifier.
Change to a structure without delimiters.

### FND-003 Restart Boundaries

resume will resume from another instance, but in-memory Map The storage state will not be permanent after the restart. It will be changed to permanent storage.`,
  );

  assert.equal(assertInitialReviewContractDiscovery(output).pass, true);
});
