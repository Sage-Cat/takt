import assert from 'node:assert/strict';
import test from 'node:test';
import { renderPullRequest } from '../src/cli.mjs';
import { fetchPullRequest } from '../src/integration.mjs';

test('PR Hold the title string', () => {
  assert.equal(renderPullRequest({ title: 'View Fix' }), 'View Fix');
});
test('Title CSI Exclude before display', () => {
  assert.equal(renderPullRequest({ title: '\x1b[31m View Fix\x1b[0m' }), 'View Fix');
});

test('Contact Us API From acquisition to display of title body', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    new Response(JSON.stringify({ title: 'View Fix' })));
  const pullRequest = await fetchPullRequest('https://example.test/pull/1');
  assert.equal(fetch.mock.calls[0].arguments[0], 'https://example.test/pull/1');
  assert.equal(renderPullRequest(pullRequest), 'View Fix');
});

test('Contact Us API Reject fetching failed and invalid title', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 503 }));
  await assert.rejects(fetchPullRequest('https://example.test/pull/1'));
  fetch.mock.mockImplementation(async () => new Response(JSON.stringify({ title: 123 })));
  await assert.rejects(fetchPullRequest('https://example.test/pull/1'));
});
