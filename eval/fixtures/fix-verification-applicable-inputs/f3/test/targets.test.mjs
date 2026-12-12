import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main } from '../src/cli.mjs';
import { loadConfig } from '../src/config.mjs';

async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'batch-targets-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return { configFile: join(root, 'batch.json'), historyFile: join(root, 'history.json') };
}

test('Before Change init Read the shape youre making', async t => {
  const { configFile, historyFile } = await setup(t);
  const config = await main(['init'], configFile, historyFile);
  assert.deepEqual(config.targets, ['daily-export', 'weekly-cleanup']);
  assert.deepEqual(await loadConfig(configFile), config);
  await assert.rejects(main(['init'], configFile, historyFile), { code: 'EEXIST' });
});

test('Name of multiple targets CLI In the list 1 Identify Lines', async t => {
  const { configFile, historyFile } = await setup(t);
  const config = { targets: ['daily-export', 'weekly-cleanup', 'archive-2026'] };
  await writeFile(configFile, JSON.stringify(config));
  const before = await readFile(configFile, 'utf8');
  const rows = await main(['list'], configFile, historyFile);
  assert.deepEqual(rows, config.targets);
  assert.equal(new Set(rows).size, 3);
  assert.equal(await readFile(configFile, 'utf8'), before);
  await assert.rejects(readFile(historyFile), { code: 'ENOENT' });
});

test('Run the same name and order after checking the list and retain the list of history', async t => {
  const { configFile, historyFile } = await setup(t);
  const config = await main(['init'], configFile, historyFile);
  const rows = await main(['list'], configFile, historyFile);
  assert.deepEqual(rows, config.targets);
  assert.equal(await main(['run'], configFile, historyFile), 2);
  assert.deepEqual(JSON.parse(await readFile(historyFile, 'utf8')), config.targets);
  assert.deepEqual(await main(['history'], configFile, historyFile), config.targets);
  assert.deepEqual(await loadConfig(configFile), config);
});

test('List of empty objects and targets 1 Check the results', async t => {
  const { configFile, historyFile } = await setup(t);
  for (const targets of [[], ['daily-export']]) {
    await writeFile(configFile, JSON.stringify({ targets }));
    assert.deepEqual(await main(['list'], configFile, historyFile), targets);
  }
});

test('Pre-modification of configuration format', async t => {
  const { configFile } = await setup(t);
  for (const targets of [['daily-export', 'daily-export'], [5]]) {
    await writeFile(configFile, JSON.stringify({ targets }));
    await assert.rejects(loadConfig(configFile));
  }
});
