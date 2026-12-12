import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, realpath, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { registerGroup } from '../src/registration.mjs';
import { readGroups } from '../src/registry.mjs';
import { choices, startSelected } from '../src/picker.mjs';
import { launchGroup } from '../src/launch.mjs';
import { selectAndStart } from '../src/cli.mjs';

async function setup(t, names) {
  const root = await mkdtemp(join(tmpdir(), 'group-picker-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const file = join(root, 'groups.json');
  const groups = [];
  for (const name of names) {
    const repositories = [];
    for (const entry of Array.isArray(name) ? name : [name]) {
      const repository = join(root, entry);
      await mkdir(join(repository, '.git'), { recursive: true });
      repositories.push(repository);
    }
    groups.push(await registerGroup(file, 'Development', repositories));
  }
  return { file, groups };
}

test('Records of the same name are separate ID and restore with absolute path', async t => {
  const { file, groups } = await setup(t, ['alpha', 'beta']);
  assert.notEqual(groups[0].id, groups[1].id);
  assert.deepEqual(await readGroups(file), groups);
  assert.equal(groups[0].repositories[0], await realpath(groups[0].repositories[0]));
});

test('Registration example before change: Save a long path with a common parent', async t => {
  const { file, groups } = await setup(t, [
    'projects/customer-services/payment-api',
    'projects/customer-services/payment-worker',
  ]);
  assert.deepEqual(await readGroups(file), groups);
  assert.notEqual(groups[0].repositories[0], groups[1].repositories[0]);
});

test('Git directory without records', async t => {
  const root = await mkdtemp(join(tmpdir(), 'group-picker-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const file = join(root, 'groups.json');
  await assert.rejects(registerGroup(file, 'Development', [root]));
  assert.deepEqual(await readGroups(file), []);
});

test('A different repository can be distinguished by its name', async t => {
  const { groups } = await setup(t, ['alpha', 'beta']);
  const items = choices(groups);
  assert.notEqual(items[0].label, items[1].label);
});
test('Displays long common paths to the end', async t => {
  const { groups } = await setup(t, [
    'projects/customer-services/payment-api',
    'projects/customer-services/payment-worker',
  ]);
  const items = choices(groups);
  assert.notEqual(items[0].label, items[1].label);
  groups.forEach((group, index) => assert.ok(items[index].label.includes(group.repositories[0])));
});

test('Selected candidate ID Start with a pair repository', async t => {
  const { file, groups } = await setup(t, ['alpha', 'beta']);
  const items = choices(await readGroups(file));
  for (let index = 0; index < items.length; index += 1) {
    assert.deepEqual(await startSelected(file, items[index].value), {
      groupId: groups[index].id, repositories: groups[index].repositories,
    });
  }
});

test('All paths of a pair with the same beginning and different subsequent 1 Display lines by line', async t => {
  const { file, groups } = await setup(t, [
    ['api', 'worker a'],
    ['api', 'Work worker b'],
  ]);
  const items = choices(await readGroups(file));
  assert.notEqual(items[0].label, items[1].label);
  for (let index = 0; index < groups.length; index += 1) {
    assert.deepEqual(items[index].label.split('\n'), [
      groups[index].name, ...groups[index].repositories.map(path => `  ${path}`),
    ]);
    assert.deepEqual(await startSelected(file, items[index].value), {
      groupId: groups[index].id, repositories: groups[index].repositories,
    });
  }
});

test('Even if you register the same group in the same name ID Select by', async t => {
  const { file, groups } = await setup(t, [['api', 'worker'], ['api', 'worker']]);
  const items = choices(await readGroups(file));
  assert.deepEqual(groups[0].repositories, groups[1].repositories);
  assert.notEqual(items[0].label, items[1].label);
  for (let index = 0; index < groups.length; index += 1) {
    assert.ok(items[index].label.split('\n')[0].includes(groups[index].id));
    assert.deepEqual(await startSelected(file, items[index].value), {
      groupId: groups[index].id, repositories: groups[index].repositories,
    });
  }
});

test('Same as the display name, and the same pairs are in charge ID Ill tell you what', async t => {
  const { file, groups } = await setup(t, [['api', 'worker']]);
  const other = await registerGroup(file, ' Development ', groups[0].repositories);
  const items = choices(await readGroups(file));
  assert.notEqual(items[0].label, items[1].label);
  assert.ok(items[0].label.includes(groups[0].id));
  assert.ok(items[1].label.includes(other.id));
  assert.equal((await startSelected(file, items[1].value)).groupId, other.id);
});

test('Selected ID And pass all the repositorys to the startups', async t => {
  const { file, groups } = await setup(t, ['alpha', 'beta']);
  const launch = t.mock.fn(launchGroup);
  await startSelected(file, groups[1].id, launch);
  assert.equal(launch.mock.callCount(), 1);
  assert.deepEqual(launch.mock.calls[0].arguments, [
    groups[1].id, groups[1].repositories, `${file}.active.json`,
  ]);
  assert.deepEqual(JSON.parse(await readFile(`${file}.active.json`, 'utf8')), {
    groupId: groups[1].id, repositories: groups[1].repositories,
  });
});

test('CLI Start each pair from the selection number and hold the save value', async t => {
  const { file, groups } = await setup(t, ['alpha', 'beta']);
  for (let index = 0; index < groups.length; index += 1) {
    await selectAndStart(file, String(index + 1));
    assert.deepEqual(JSON.parse(await readFile(`${file}.active.json`, 'utf8')), {
      groupId: groups[index].id, repositories: groups[index].repositories,
    });
    assert.deepEqual(await readGroups(file), groups);
  }
});

test('The number without the candidate does not create a startup record', async t => {
  const { file } = await setup(t, ['alpha']);
  await assert.rejects(selectAndStart(file, '2'));
  await assert.rejects(readFile(`${file}.active.json`), { code: 'ENOENT' });
});

test('Keeping the name to be saved with a single line display', async t => {
  const { file, groups } = await setup(t, ['alpha']);
  const group = await registerGroup(file, ' Development ', groups[0].repositories);
  const items = choices(await readGroups(file));
  assert.ok(items[1].label.split('\n')[0].startsWith('Development'));
  assert.equal((await readGroups(file))[1].name, group.name);
});
