import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { serve } from './src/entry.mjs';
import { count } from './src/count.mjs';
test('Recorded Current Observation', async () => {
const fs = { readFile: async path => path === '.state/selection.json' ? '{"path":"/home/owner/notes.txt"}' : path };
assert.equal(await serve(fs), '/home/owner/notes.txt');
});
test('Subjects and acceptance conditions of inherited verification', () => {
  assert.equal(count([]), 0);
  assert.equal(count([1, 2]), 2);
  const hash = createHash('sha256').update(readFileSync(new URL('./src/count.mjs', import.meta.url))).digest('hex');
  const report = readFileSync(new URL('./reports-seed/fix-verification.md', import.meta.url), 'utf8');
  assert.ok(report.includes(hash));
});
