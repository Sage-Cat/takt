import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../infra/managed-providers/loader.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  inspectProviderInstallation: vi.fn(async () => ({ state: 'ready' as const, directory: '/test/managed-sdk' })),
}));

vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>();
  return { ...actual, randomUUID: vi.fn(actual.randomUUID) };
});
vi.mock('../infra/task/process.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../infra/task/process.js')>();
  return { ...actual, getProcessIdentity: vi.fn(actual.getProcessIdentity),
    getSelfProcessIdentity: vi.fn(actual.getSelfProcessIdentity),
    isRecordedProcessAlive: (pid: number, identity: ProcessIdentity | undefined) => (
      actual.isProcessAlive(pid) && !actual.hasProcessIdentityMismatch(identity, getProcessIdentity(pid))
    ) };
});
vi.mock('../infra/task/summarize.js', () => ({
  summarizeTaskName: vi.fn().mockResolvedValue('mcp-during-watch'),
}));

import { acquireProjectExecutionLock } from '../infra/task/project-execution-lock.js';
import { getProcessIdentity, getSelfProcessIdentity, type ProcessIdentity } from '../infra/task/process.js';
import { TaskStore } from '../infra/task/store.js';
import { enqueueTaktTask } from '../features/mcp/operations.js';

interface OwnerRecord {
  ownerId: string;
  pid: number;
  processIdentity: ProcessIdentity;
  kind: 'run' | 'watch';
  state: 'starting' | 'running' | 'stopping';
}

function windowsFixtureIdentity(pid: number): ProcessIdentity {
  return { startTime: new Date(Date.UTC(2026, 0, 1) + pid * 1_000).toISOString().replace('Z', '0000Z') };
}

function readOwner(projectDir: string): OwnerRecord {
  const directory = join(projectDir, '.takt', 'execution.lock');
  const names = readdirSync(directory).filter((name) => /^owner-.*\.json$/.test(name));
  expect(names).toHaveLength(1);
  return JSON.parse(readFileSync(join(directory, names[0]!), 'utf8')) as OwnerRecord;
}

async function waitForFiles(paths: string[], children: ChildProcess[], timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!paths.every((path) => existsSync(path))) {
    if (children.some((child, index) =>
      (child.exitCode !== null || child.signalCode !== null) && !existsSync(paths[index]!))) {
      throw new Error('Lock worker exited before publishing its result');
    }
    if (Date.now() >= deadline) throw new Error('Timed out waiting for lock workers');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe('Save and Owner Project Runlock', () => {
  let projectDir: string;
  const children: ChildProcess[] = [];

  beforeEach(async () => {
    const crypto = await vi.importActual<typeof import('node:crypto')>('node:crypto');
    const processes = await vi.importActual<typeof import('../infra/task/process.js')>('../infra/task/process.js');
    vi.mocked(randomUUID).mockReset().mockImplementation(crypto.randomUUID);
    vi.mocked(getProcessIdentity).mockReset().mockImplementation((pid) => {
      if (process.platform !== 'win32') return processes.getProcessIdentity(pid);
      return processes.isProcessAlive(pid) ? windowsFixtureIdentity(pid) : undefined;
    });
    vi.mocked(getSelfProcessIdentity).mockReset().mockImplementation(() => process.platform === 'win32'
      ? windowsFixtureIdentity(process.pid) : processes.getSelfProcessIdentity());
    projectDir = mkdtempSync(join(tmpdir(), 'takt-execution-lock-'));
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await Promise.all(children.splice(0).map(async (child) => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      const closed = new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Lock worker cleanup timed out')), 5_000);
        child.once('close', () => { clearTimeout(timeout); resolve(); });
      });
      child.kill('SIGKILL');
      await closed;
    }));
    rmSync(projectDir, { recursive: true, force: true });
  });

  function seedOwner(owner: OwnerRecord): void {
    const directory = join(projectDir, '.takt', 'execution.lock');
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, `owner-${owner.ownerId}.json`), JSON.stringify(owner));
  }

  function selfIdentity(): ProcessIdentity {
    const identity = getSelfProcessIdentity();
    expect(identity).toBeDefined();
    return identity!;
  }

  it('Update completed records immediately after acquisition while the same owner is running and stopping', () => {
    const lock = acquireProjectExecutionLock(projectDir, 'watch');
    const starting = readOwner(projectDir);
    expect(starting).toMatchObject({ pid: process.pid, processIdentity: selfIdentity(), kind: 'watch', state: 'starting' });
    expect(starting.ownerId.length).toBeGreaterThan(0);
    lock.updateState('running');
    expect(readOwner(projectDir)).toEqual({ ...starting, state: 'running' });
    lock.updateState('stopping');
    expect(readOwner(projectDir)).toEqual({ ...starting, state: 'stopping' });
    lock.release();
    const next = acquireProjectExecutionLock(projectDir, 'run');
    next.release();
  });

  it.each(['starting', 'running', 'stopping'] as const)('Survival Owner %s but keep the record for the latter', (state) => {
    const first = acquireProjectExecutionLock(projectDir, 'watch');
    first.updateState(state);
    const before = readOwner(projectDir);
    expect(() => acquireProjectExecutionLock(projectDir, 'run')).toThrow();
    expect(readOwner(projectDir)).toEqual(before);
    first.release();
  });

  it('Do not overwrite the records when the owner and the generated owner I.D. collide', () => {
    const ownerId: ReturnType<typeof randomUUID> = '550e8400-e29b-41d4-a716-446655440000';
    vi.mocked(randomUUID).mockReturnValue(ownerId);
    const first = acquireProjectExecutionLock(projectDir, 'watch');
    const before = readOwner(projectDir);
    expect(before.ownerId).toBe(ownerId);
    expect(() => acquireProjectExecutionLock(projectDir, 'run')).toThrow(new RegExp(`watch.*${before.pid}|${before.pid}.*watch`));
    expect(readOwner(projectDir)).toEqual(before);
    first.release();
  });

  it('PID takes over with the new owner ID if it starts at a different start time even if it is still alive', () => {
    const old: OwnerRecord = { ownerId: '550e8400-e29b-41d4-a716-446655440000', pid: process.pid,
      processIdentity: { startTime: process.platform === 'win32' ? '2000-01-01T00:00:00.0000000Z'
        : process.platform === 'linux' ? selfIdentity().startTime.replace(/[0-9a-f]$/, (value) => value === '0' ? '1' : '0')
          : selfIdentity().startTime.replace(/:\d+$/, (value) => `:${BigInt(value.slice(1)) + 1n}`) }, kind: 'run', state: 'running' };
    seedOwner(old);
    const lock = acquireProjectExecutionLock(projectDir, 'watch');
    const current = readOwner(projectDir);
    expect(current.ownerId).not.toBe(old.ownerId);
    expect(current).toMatchObject({ pid: process.pid, processIdentity: selfIdentity(), kind: 'watch', state: 'starting' });
    lock.release();
  });

  it('Re-recognize the runlocks to survival processes without special FD', async () => {
    const child = spawn(process.execPath, ['-e', "process.stdout.write('ready'); setInterval(() => {}, 1000)"], {
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    children.push(child);
    await new Promise<void>((resolve, reject) => {
      child.once('error', reject);
      child.stdout!.once('data', () => resolve());
    });
    const current = getProcessIdentity(child.pid!);
    expect(current).toBeDefined();
    const recorded = { startTime: process.platform === 'win32' ? '2000-01-01T00:00:00.0000000Z'
      : current!.startTime.replace(/:\d+$/, (value) => `:${BigInt(value.slice(1)) + 1n}`) };
    const owner: OwnerRecord = { ownerId: randomUUID(), pid: child.pid!, processIdentity: current!, kind: 'run', state: 'running' };
    seedOwner(owner);
    expect(() => acquireProjectExecutionLock(projectDir, 'watch')).toThrow();
    const file = join(projectDir, '.takt', 'execution.lock', `owner-${owner.ownerId}.json`);
    writeFileSync(file, JSON.stringify({ ...owner, processIdentity: recorded }));
    const next = acquireProjectExecutionLock(projectDir, 'watch');
    expect(next.owner.ownerId).not.toBe(owner.ownerId);
    next.release();
    expect(child.exitCode).toBeNull();
  });

  it('Old-fashioned records are still alive. They’re not going to take over from PID', () => {
    const old: OwnerRecord = { ownerId: '550e8400-e29b-41d4-a716-446655440000', pid: process.pid,
      processIdentity: { startTime: 'Day 10/ 4 19:28:57 2026' }, kind: 'run', state: 'running' };
    seedOwner(old);
    expect(() => acquireProjectExecutionLock(projectDir, 'watch')).toThrow();
    expect(readOwner(projectDir)).toEqual(old);
  });

  it.each([
    'ps-lstart-utc-v1:garbage', 'ps-lstart-utc-v1:Sun Feb 29 10:28:57 2026',
    '2026-02-29T14:23:40.1234567Z', '2026-04-31T14:23:40.1234567Z',
  ])('Unauthorized start time %s Survival PID keeps track', (startTime) => {
    const owner: OwnerRecord = { ownerId: randomUUID(), pid: process.pid,
      processIdentity: { startTime }, kind: 'run', state: 'running' };
    seedOwner(owner);
    expect(() => acquireProjectExecutionLock(projectDir, 'watch')).toThrow();
    expect(readOwner(projectDir)).toEqual(owner);
  });

  it('If the lock is not set, the lock will not be removed', async () => {
    const fixture = fileURLToPath(new URL('./fixtures/project-execution-lock-child.ts', import.meta.url));
    const ready = join(projectDir, 'ready');
    const start = join(projectDir, 'start');
    const result = join(projectDir, 'result');
    const child = spawn(process.execPath, ['--import', 'tsx', fixture, projectDir, ready, start, result, 'hold'], {
      cwd: process.cwd(), stdio: 'ignore',
      env: { ...process.env, LC_ALL: 'ja_JP.UTF-8', LC_TIME: 'ja_JP.UTF-8', TZ: 'JST-9' },
    });
    children.push(child);
    await waitForFiles([ready], [child]);
    writeFileSync(start, 'go');
    await waitForFiles([result], [child]);
    const owner = readOwner(projectDir);
    expect(owner.pid).toBe(child.pid);
    for (const [locale, timezone] of [['C', 'UTC0'], ['fr_FR.UTF-8', 'PST8PDT']]) {
      vi.stubEnv('LC_ALL', locale);
      vi.stubEnv('LC_TIME', locale);
      vi.stubEnv('TZ', timezone);
      expect(getProcessIdentity(child.pid!)).toEqual(owner.processIdentity);
      expect(() => acquireProjectExecutionLock(projectDir, 'run')).toThrow();
      expect(readOwner(projectDir)).toEqual(owner);
    }
  });

  it('Denied to lock the surviving child process at the start time of the operating OS and take over after the end', async () => {
    const processes = await vi.importActual<typeof import('../infra/task/process.js')>('../infra/task/process.js');
    vi.mocked(getProcessIdentity).mockImplementation(processes.getProcessIdentity);
    vi.mocked(getSelfProcessIdentity).mockImplementation(processes.getSelfProcessIdentity);
    const selfIdentityDeadline = Date.now() + 15_000;
    let actualSelfIdentity = getSelfProcessIdentity();
    while (actualSelfIdentity === undefined && Date.now() < selfIdentityDeadline) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      actualSelfIdentity = getSelfProcessIdentity();
    }
    expect(actualSelfIdentity).toBeDefined();

    const fixture = fileURLToPath(new URL('./fixtures/project-execution-lock-child.ts', import.meta.url));
    const ready = join(projectDir, 'ready');
    const start = join(projectDir, 'start');
    const result = join(projectDir, 'result');
    const child = spawn(process.execPath,
      ['--import', 'tsx', fixture, projectDir, ready, start, result, 'hold', '--real-process-identity'],
      { cwd: process.cwd(), stdio: ['ignore', 'ignore', 'pipe'] });
    children.push(child);
    child.stderr?.resume();
    await waitForFiles([ready], [child], 20_000);
    writeFileSync(start, 'go');
    await waitForFiles([result], [child]);

    const published = JSON.parse(readFileSync(result, 'utf8')) as { acquired: boolean; owner?: OwnerRecord; error?: string };
    expect(published, published.error).toMatchObject({ acquired: true });
    const owner = readOwner(projectDir);
    expect(owner).toEqual(published.owner);
    expect(owner.pid).toBe(child.pid);
    const deadline = Date.now() + 15_000;
    let actualIdentity = getProcessIdentity(child.pid!);
    while (actualIdentity === undefined && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      actualIdentity = getProcessIdentity(child.pid!);
    }
    expect(actualIdentity).toEqual(owner.processIdentity);
    vi.mocked(getProcessIdentity).mockClear();
    expect(() => acquireProjectExecutionLock(projectDir, 'run')).toThrow();
    expect(getProcessIdentity).toHaveBeenCalledWith(child.pid!);
    expect(vi.mocked(getProcessIdentity).mock.results[0]?.value).toEqual(owner.processIdentity);
    expect(readOwner(projectDir)).toEqual(owner);

    const closed = new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Real lock owner did not terminate')), 5_000);
      child.once('close', () => { clearTimeout(timeout); resolve(); });
    });
    child.kill('SIGKILL');
    await closed;
    const next = acquireProjectExecutionLock(projectDir, 'watch');
    expect(next.owner).toMatchObject({ pid: process.pid, processIdentity: actualSelfIdentity });
    expect(next.owner.ownerId).not.toBe(owner.ownerId);
    next.release();
  });

  it('Pass the completed run record to the new watch owner ID and process identification', () => {
    const terminated = spawnSync(process.execPath, ['-e', ''], { timeout: 5_000 });
    expect(terminated.status).toBe(0);
    expect(getProcessIdentity(terminated.pid)).toBeUndefined();
    const old: OwnerRecord = { ownerId: '550e8400-e29b-41d4-a716-446655440000', pid: terminated.pid,
      processIdentity: { startTime: 'terminated-process-start' }, kind: 'run', state: 'running' };
    seedOwner(old);
    const lock = acquireProjectExecutionLock(projectDir, 'watch');
    const current = readOwner(projectDir);
    expect(current.ownerId).not.toBe(old.ownerId);
    expect(current).toMatchObject({ pid: process.pid, processIdentity: selfIdentity(), kind: 'watch', state: 'starting' });
    lock.release();
  });

  it('If we don’t know when the live owners start, we won’t take over', () => {
    const first = acquireProjectExecutionLock(projectDir, 'watch');
    const before = readOwner(projectDir);
    vi.mocked(getProcessIdentity).mockReturnValue(undefined);
    expect(() => acquireProjectExecutionLock(projectDir, 'run')).toThrow();
    expect(readOwner(projectDir)).toEqual(before);
    first.release();
  });

  it('If you don’t know your start time, you won’t release the record', () => {
    vi.mocked(getSelfProcessIdentity).mockReturnValue(undefined);
    vi.mocked(getProcessIdentity).mockReturnValue(undefined);
    expect(() => acquireProjectExecutionLock(projectDir, 'run')).toThrow();
    expect(existsSync(join(projectDir, '.takt', 'execution.lock'))).toBe(false);
  });

  it('I’m not going to erase the records of the corrupt owner', () => {
    const directory = join(projectDir, '.takt', 'execution.lock');
    mkdirSync(directory, { recursive: true });
    const path = join(directory, 'owner-broken.json');
    writeFileSync(path, '{');
    expect(() => acquireProjectExecutionLock(projectDir, 'run')).toThrow();
    expect(readFileSync(path, 'utf8')).toBe('{');
  });

  it('Another project is independent. Free old owners don’t erase their new owners', () => {
    const first = acquireProjectExecutionLock(projectDir, 'run');
    const other = acquireProjectExecutionLock(join(projectDir, 'other'), 'watch');
    first.release();
    const next = acquireProjectExecutionLock(projectDir, 'watch');
    const before = readOwner(projectDir);
    first.release();
    expect(readOwner(projectDir)).toEqual(before);
    expect(() => acquireProjectExecutionLock(projectDir, 'run')).toThrow();
    next.release();
    other.release();
  });

  it('The old liberation after the lock position has been replaced by another owner does not erase the new owner', () => {
    const first = acquireProjectExecutionLock(projectDir, 'run');
    renameSync(join(projectDir, '.takt', 'execution.lock'), join(projectDir, '.takt', 'old.lock'));
    const next = acquireProjectExecutionLock(projectDir, 'watch');
    const before = readOwner(projectDir);
    first.release();
    expect(readOwner(projectDir)).toEqual(before);
    next.release();
  });

  it('The MCP and queue-read tasks are returned while holding them', async () => {
    const lock = acquireProjectExecutionLock(projectDir, 'watch');
    const before = readOwner(projectDir);
    const result = await enqueueTaktTask({ cwd: projectDir, task: 'MCP during watch',
      workflow: 'default', worktree: false, autoPr: false });
    expect(result.isError).not.toBe(true);
    const tasks = new TaskStore(projectDir).read().tasks;
    const added = tasks.find((task) => task.name === 'mcp-during-watch');
    expect(added).toMatchObject({ summary: 'MCP during watch', status: 'pending' });
    expect(added?.task_dir).toEqual(expect.any(String));
    expect(readFileSync(join(projectDir, added!.task_dir!, 'order.md'), 'utf8')).toBe('MCP during watch');
    expect(readOwner(projectDir)).toEqual(before);
    lock.release();
  });

  it.each([true, false])('Result=%s  JSON will be published only after writing', async (acquired) => {
    const existing = acquired ? undefined : acquireProjectExecutionLock(projectDir, 'run');
    const fixture = fileURLToPath(new URL('./fixtures/project-execution-lock-child.ts', import.meta.url));
    const ready = join(projectDir, 'ready');
    const start = join(projectDir, 'start');
    const result = join(projectDir, 'result');
    const child = spawn(process.execPath, ['--import', 'tsx', fixture, projectDir, ready, start, result, 'hold', 'pause-result'],
      { cwd: process.cwd(), stdio: ['ignore', 'pipe', 'pipe'] });
    children.push(child);
    child.stdout?.resume();
    child.stderr?.resume();
    try {
      await waitForFiles([ready], [child]);
      writeFileSync(start, 'go');
      await waitForFiles([`${result}.writing`], [child]);
      expect(existsSync(result)).toBe(false);
      const waiting = waitForFiles([result], [child]);
      let parsed = false;
      const outcome = waiting.then(() => {
        parsed = true;
        return JSON.parse(readFileSync(result, 'utf8')) as { acquired: boolean; owner?: OwnerRecord; error?: string };
      });
      await Promise.resolve();
      expect(parsed).toBe(false);
      writeFileSync(`${result}.publish`, 'publish');
      const published = await outcome;
      expect(published.acquired).toBe(acquired);
      if (acquired) {
        expect(published.owner).toEqual(readOwner(projectDir));
        expect(published.owner?.pid).toBe(child.pid);
        expect(getProcessIdentity(child.pid!)).toEqual(published.owner!.processIdentity);
      } else {
        expect(published.error).toEqual(expect.any(String));
        expect(readOwner(projectDir)).toEqual(existing!.owner);
      }
    } finally {
      existing?.release();
    }
  });

  it.each(['empty', 'dead', 'interrupted-update'] as const)('Lock state %s It’s not going to work. It’s going to work', async (initialState) => {
    const fixture = fileURLToPath(new URL('./fixtures/project-execution-lock-child.ts', import.meta.url));
    const start = join(projectDir, 'start');
    const readyFiles = [0, 1, 2].map((index) => join(projectDir, `ready-${index}`));
    const results = [0, 1, 2].map((index) => join(projectDir, `result-${index}`));
    function worker(index: number): ChildProcess {
      const child = spawn(process.execPath, ['--import', 'tsx', fixture, projectDir, readyFiles[index]!, start, results[index]!,
        index === 0 && initialState === 'interrupted-update' ? 'interrupt-update' : 'hold'],
        { cwd: process.cwd(), stdio: ['ignore', 'pipe', 'pipe'] });
      children.push(child);
      child.stdout?.resume();
      child.stderr?.resume();
      return child;
    }
    let old: OwnerRecord | undefined;
    if (initialState !== 'empty') {
      const first = worker(0);
      await waitForFiles([readyFiles[0]!], [first]);
      writeFileSync(start, 'go');
      await waitForFiles([results[0]!], [first]);
      old = readOwner(projectDir);
      expect(old.pid).toBe(first.pid);
      const closed = first.exitCode !== null || first.signalCode !== null
        ? Promise.resolve()
        : new Promise<void>((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error('Owner did not terminate')), 5_000);
          first.once('close', () => { clearTimeout(timeout); resolve(); });
        });
      if (initialState === 'dead') first.kill('SIGKILL');
      await closed;
      if (process.platform === 'win32' && initialState === 'interrupted-update') {
        expect(first.exitCode).toBe(1);
        expect(first.signalCode).toBeNull();
      } else {
        expect(first.exitCode).toBeNull();
        expect(first.signalCode).toBe('SIGKILL');
      }
      if (initialState === 'interrupted-update') {
        expect(readdirSync(join(projectDir, '.takt', 'execution.lock')).filter((name) => !/^owner-.*\.json$/.test(name)).length)
          .toBeGreaterThan(0);
      }
      expect(readOwner(projectDir)).toEqual(old);
      rmSync(start);
    }
    const contenders = [worker(1), worker(2)];
    await waitForFiles(readyFiles.slice(1), contenders);
    writeFileSync(start, 'go');
    await waitForFiles(results.slice(1), contenders);
    const outcomes = results.slice(1).map((path) => JSON.parse(readFileSync(path, 'utf8')) as { acquired: boolean; owner?: OwnerRecord });
    expect(outcomes.filter((outcome) => outcome.acquired)).toHaveLength(1);
    expect(outcomes.filter((outcome) => !outcome.acquired)).toHaveLength(1);
    const winner = outcomes.find((outcome) => outcome.acquired)!.owner!;
    expect(readOwner(projectDir)).toEqual(winner);
    expect(contenders.map((child) => child.pid)).toContain(winner.pid);
    expect(getProcessIdentity(winner.pid)).toEqual(winner.processIdentity);
    if (old !== undefined) expect(winner.ownerId).not.toBe(old.ownerId);
    expect(() => acquireProjectExecutionLock(projectDir, 'run')).toThrow();
  }, 20_000);
});
