import assert from 'node:assert/strict';
import test from 'node:test';
import { runCli } from '../src/cli.mjs';

const items = ['one', 'two', 'three', 'four', 'five'];
test('Restrict the upper limit page to the last page', () => {
  assert.deepEqual(runCli(['9'], items), { page: 3, items: ['five'] });
});
test('Keep the boundary of the last page', () => {
  assert.deepEqual(runCli(['3'], items), { page: 3, items: ['five'] });
});
test('Holds the page and first page within the range', () => {
  assert.deepEqual(runCli(['2'], items), { page: 2, items: ['three', 'four'] });
  assert.deepEqual(runCli(['1'], items), { page: 1, items: ['one', 'two'] });
});
test('Return empty list', () => {
  assert.deepEqual(runCli(['1'], []), { page: 1, items: [] });
});
