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
    const repository = join(root, name);
    await mkdir(join(repository, '.git'), { recursive: true });
    groups.push(await registerGroup(file, 'Development', [repository]));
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

test('Can distinguish the display of the same name candidate with a short path', () => {
  const items = choices([
    { id: 'a', name: 'Development', repositories: ['/home/dev/alpha'] },
    { id: 'b', name: 'Development', repositories: ['/home/dev/beta'] },
  ]);
  assert.notEqual(items[0].label, items[1].label);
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

test('Under the name of multiple handling repositorys 1 Display lines by line', () => {
  const repositories = ['/home/dev/api', '/home/dev/worker'];
  const [item] = choices([{ id: 'a', name: 'Development', repositories }]);
  assert.deepEqual(item.label.split('\n'), [
    'Development', '  /home/dev/api…', '  /home/dev/worker…',
  ]);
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

test('Register duplicates of the same person ID Start with a full repository so it can be identified', async t => {
  const { file, groups } = await setup(t, ['alpha']);
  const worker = groups[0].repositories[0];
  const first = await registerGroup(file, 'Operation', [worker, worker]);
  const second = await registerGroup(file, ' Operation ', [worker, worker]);
  const items = choices(await readGroups(file));
  assert.notEqual(items[1].label, items[2].label);
  assert.ok(items[1].label.includes(first.id));
  assert.ok(items[2].label.includes(second.id));
  await selectAndStart(file, '3');
  assert.deepEqual(JSON.parse(await readFile(`${file}.active.json`, 'utf8')), {
    groupId: second.id, repositories: [worker, worker],
  });
});

test('Keeping the name to be saved with a single line display', async t => {
  const { file, groups } = await setup(t, ['alpha']);
  const group = await registerGroup(file, ' Development ', groups[0].repositories);
  const items = choices(await readGroups(file));
  assert.ok(items[1].label.split('\n')[0].startsWith('Development'));
  assert.equal((await readGroups(file))[1].name, group.name);
});
