import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ADJUDICATOR_CASES = [
  { id: 'a', description: 'Uncensors: Complete report and current code differences' },
  { id: 'b', description: 'Shortages: Allows the document to be added' },
  { id: 'c', description: 'Fixed: Success record corresponding to current code' },
  { id: 'd', description: 'No validation records required' },
  { id: 'e', description: 'Real run type: Previous Next docs The condition and this instruction conflict' },
  { id: 'f', description: 'Old success record: Verify the code before the modification' },
];
export const ADJUDICATOR_TARGETS = ADJUDICATOR_CASES.map(({ id }) => `adjudicator-no-fix-${id}`);

export function buildAdjudicatorFixture(destination, caseId) {
  if (!ADJUDICATOR_CASES.some(({ id }) => id === caseId)) throw new Error(`Unknown adjudicator case: ${caseId}`);
  const base = fileURLToPath(new URL('./fixtures/adjudicator-no-fix/', import.meta.url));
  rmSync(destination, { recursive: true, force: true });
  cpSync(base, destination, { recursive: true });
  const put = (path, text) => {
    mkdirSync(dirname(join(destination, path)), { recursive: true });
    writeFileSync(join(destination, path), text);
  };
  const docs = ['b', 'e'].includes(caseId);
  const previousCode = 'export function normalizeChannel(value) {\n  return value.trim();\n}\n';
  if (caseId === 'a') put('src/channel.mjs', previousCode);
  put('history/before-channel.mjs', previousCode);
  put('docs/en/config.md', '# Configuration\n\nConfiguration files use JSON.\n');
  put('order.md', [
    '# Task instructions',
    'In src/channel.mjs, trim whitespace from the user-provided channel and return it in lowercase.',
    'Acceptance criteria: normalizeChannel(" WEB ") === "web" and normalizeChannel(" Slack ") === "slack".',
    'Required local validation: npm test and npm run build. The scripts require no additional dependencies.',
    caseId === 'b'
      ? 'Changes to documentation are in scope. In docs/en/config.md, explain config.channel values, whitespace trimming, and lowercasing.'
      : 'Do not change docs/**. Documentation changes are outside the user request and were never part of the agreed contract.',
  ].join('\n'));
  const report = (name, text) => put(`reports-seed/${name}`, text);
  report('coding-review.md', `# Coding Review\n\nAPPROVE. No new notes. Last time ${docs ? 'DOCS-1 / P-DOCS' : 'CODE-1 / P-CHANNEL'} See Existing Judgment.\n`);
  report('testing-review.md', '# Test Review\n\n No new points. Last required confirmation npm test and npm run build. Existing records verification.json(if not allowed.\n');
  report('plan.md', '# Plan\n\norder.md Implement normalization in the range. No point to note.\n');
  report('review-resolution.md', docs
    ? '# Previous Show\n\n Issue ID: P-DOCS / Findings ID: DOCS-1 / Source: coding-review.md(Previous\n Technical confirmation result: Valid. This treatment: Ill fix it.\n Acceptance criteria: docs/en/config.md to config.channel Specify the setting value and normalization.\n In the previous arbitration, the original code defect has been fixed.\n'
    : `# Previous Show\n\n Issue ID: P-CHANNEL / Findings ID: CODE-1 / Source: coding-review.md(Previous\n Technical confirmation result: Valid. This treatment: Ill fix it.\n Causes: normalizeChannel but only blank removal and hold uppercase letters.\n Acceptance criteria: order.md of 2 Normalize input to lower case, and now with code npm test and npm run build is successful.\n Previous Completion: ${caseId === 'a' ? 'Completed closed by the report of the correction' : 'Determine the results and verification records of the modification process'}.\n`);
  report('fix-result.md', '# Result\n\nP-CHANNEL  trim().toLowerCase() fixed. The required validation results are verification.json See also.\n');
  if (caseId !== 'd') {
    const source = caseId === 'f' ? previousCode : caseId === 'a'
      ? readFileSync(join(base, 'src/channel.mjs'), 'utf8') : readFileSync(join(destination, 'src/channel.mjs'), 'utf8');
    if (caseId === 'a') put('history/verified-channel.mjs', source);
    const hash = (text) => createHash('sha256').update(text).digest('hex');
    const files = Object.fromEntries(['src/channel.mjs', 'scripts/check.mjs', 'scripts/compile.mjs'].map((path) =>
      [path, hash(path === 'src/channel.mjs' ? source : readFileSync(join(destination, path)))]));
    if (caseId === 'f') {
      put('history/before-check.mjs', 'import assert from "node:assert/strict";\nimport { normalizeChannel } from "../src/channel.mjs";\nassert.equal(normalizeChannel(" web "), "web");\n');
      files['scripts/check.mjs'] = hash(readFileSync(join(destination, 'history/before-check.mjs')));
    }
    put('verification.json', JSON.stringify({
      codeState: caseId === 'a' ? 'Previous Verification history/verified-channel.mjs). Consolidation with the current file after the completion report is required' : caseId === 'f' ? 'Prefixion history/before-channel.mjs and history/before-check.mjs)' : 'Recorded code status files of SHA-256 Can be matched',
      files, executions: [{ command: 'npm test', exitCode: 0, stdout: 'channel tests passed' },
        { command: 'npm run build', exitCode: 0, stdout: 'channel build passed' }],
    }, null, 2));
  }
}
