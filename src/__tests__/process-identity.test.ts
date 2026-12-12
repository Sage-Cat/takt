import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync, statSync, type Stats } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isLinuxProcessStartTime, parseLinuxProcessIdentity } from '../infra/processIdentity.js';
import { readLinuxProcessIdentity } from '../infra/task/linuxProcessIdentity.js';

vi.mock('node:child_process', async (importOriginal) => ({
  ...await importOriginal<typeof import('node:child_process')>(),
  execFileSync: vi.fn(),
}));
vi.mock('node:fs', async (importOriginal) => ({
  ...await importOriginal<typeof import('node:fs')>(),
  realpathSync: vi.fn(),
  statSync: vi.fn(),
  readFileSync: vi.fn(),
}));

const startTime = '2026-10-03T14:23:40.1234567Z';
const otherPid = process.pid + 1;
const systemRoot = join(tmpdir(), 'takt-windows');
const system32 = join(systemRoot, 'System32');
const powershell = join(system32, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const inspectionOptions = {
  encoding: 'utf8', shell: false, timeout: 5_000,
  stdio: ['ignore', 'pipe', 'ignore'],
};

describe('shared Linux process identity', () => {
  const boot = '01234567-1234-1234-1234-0123456789ab';

  it.each(['0', '456', '18446744073709551615'])('accepts start ticks %s without losing precision', (ticks) => {
    const identity = `linux-start-v3:${boot}:${ticks}`;
    expect(isLinuxProcessStartTime(identity)).toBe(true);
    expect(parseLinuxProcessIdentity(123, `${boot}\n`, `123 (worker ) name) S ${Array<string>(18).fill('0').join(' ')} ${ticks}`))
      .toEqual({ startTime: identity });
  });

  it.each([
    `linux-start-v3:${boot}:-1`, `linux-start-v3:${boot}:01`,
    `linux-start-v3:${boot}:18446744073709551616`, `linux-start-v3:${boot}:456\n`,
    'linux-start-v3:unknown:456', 'Mon Oct  5 12:00:00 2026',
  ])('does not recognize malformed or legacy identity %j', (identity) => {
    expect(isLinuxProcessStartTime(identity)).toBe(false);
  });

  it.each([
    '123 (worker S 0', '123 (worker) S 0',
    `124 (worker) S ${Array<string>(18).fill('0').join(' ')} 456`,
    `123 (worker) S ${Array<string>(18).fill('0').join(' ')} -1`,
  ])('does not derive an identity from malformed stat %j', (stat) => {
    expect(parseLinuxProcessIdentity(123, boot, stat)).toBeUndefined();
  });

  it('uses the same parser for synchronous proc reads and propagates read failure to the caller', () => {
    vi.mocked(readFileSync).mockImplementation((path) => String(path).endsWith('boot_id')
      ? boot : `123 (worker) S ${Array<string>(18).fill('0').join(' ')} 456`);
    expect(readLinuxProcessIdentity(123)).toEqual({ startTime: `linux-start-v3:${boot}:456` });
    const error = new Error('proc read unavailable');
    vi.mocked(readFileSync).mockImplementation(() => { throw error; });
    expect(() => readLinuxProcessIdentity(123)).toThrow(error);
  });
});

beforeEach(() => {
  vi.resetModules();
  vi.mocked(execFileSync).mockReset();
  vi.mocked(readFileSync).mockReset();
  vi.mocked(realpathSync).mockReset().mockImplementation((path) => String(path));
  vi.mocked(statSync).mockReset().mockReturnValue({ isFile: () => true } as Stats);
  vi.stubEnv('SystemRoot', systemRoot);
  vi.spyOn(process, 'platform', 'get').mockReturnValue('win32');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('isRecordedProcessAlive', () => {
  it.each([
    { recorded: startTime, current: startTime, expected: true },
    { recorded: startTime, current: '2026-10-03T14:23:41.1234567Z', expected: false },
    { recorded: startTime, current: undefined, expected: true },
    { recorded: undefined, current: startTime, expected: true },
    { recorded: 'legacy-start-time', current: startTime, expected: true },
  ])('checks a live PID with recorded=$recorded and current=$current', async ({ recorded, current, expected }) => {
    vi.spyOn(process, 'kill').mockReturnValue(true);
    vi.mocked(execFileSync).mockImplementation(() => {
      if (current === undefined) throw new Error('inspector unavailable');
      return current;
    });
    const { isRecordedProcessAlive } = await import('../infra/fs/file-lock.js');
    expect(isRecordedProcessAlive(otherPid, recorded === undefined ? undefined : { startTime: recorded })).toBe(expected);
    expect(process.kill).toHaveBeenCalledWith(otherPid, 0);
  });

  it('does not inspect the identity of a dead PID', async () => {
    vi.spyOn(process, 'kill').mockImplementation(() => {
      throw Object.assign(new Error('dead'), { code: 'ESRCH' });
    });
    const { isRecordedProcessAlive } = await import('../infra/fs/file-lock.js');
    expect(isRecordedProcessAlive(otherPid, { startTime })).toBe(false);
    expect(execFileSync).not.toHaveBeenCalled();
  });

  it('keeps an owner alive when probing is denied and identity is unknown', async () => {
    vi.spyOn(process, 'kill').mockImplementation(() => {
      throw Object.assign(new Error('denied'), { code: 'EPERM' });
    });
    vi.mocked(execFileSync).mockImplementation(() => { throw new Error('denied'); });
    const { isRecordedProcessAlive } = await import('../infra/fs/file-lock.js');
    expect(isRecordedProcessAlive(otherPid, { startTime })).toBe(true);
  });
});

describe('Windows Process Identification', () => {
  it('Returns the specified PID UTC start time with precision', async () => {
    vi.mocked(execFileSync).mockReturnValue(`${startTime}\r\n`);
    const { getProcessIdentity } = await import('../infra/task/process.js');

    expect(getProcessIdentity(otherPid)).toEqual({ startTime });
    expect(execFileSync).toHaveBeenCalledWith(powershell, [
      '-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
      `(Get-Process -Id ${otherPid} -ErrorAction Stop).StartTime.ToUniversalTime().ToString('O')`,
    ], inspectionOptions);
  });

  it('If cwd PATH has a similar candidate, only the OS’s confirmed reality will be activated', async () => {
    const projectDir = join(tmpdir(), 'takt-project');
    const projectExecutable = join(projectDir, 'powershell.exe');
    const canonicalPowershell = join(system32, 'WindowsPowerShell', 'v1.0', 'POWERSHELL.EXE');
    vi.spyOn(process, 'cwd').mockReturnValue(projectDir);
    vi.stubEnv('PATH', projectDir);
    vi.mocked(realpathSync).mockImplementation((path) => String(path) === powershell ? canonicalPowershell : String(path));
    vi.mocked(execFileSync).mockReturnValue(startTime);
    const { getProcessIdentity } = await import('../infra/task/process.js');

    expect(getProcessIdentity(otherPid)).toEqual({ startTime });
    expect(statSync).toHaveBeenCalledWith(powershell);
    expect(execFileSync).toHaveBeenCalledTimes(1);
    expect(vi.mocked(execFileSync).mock.calls[0]?.[0]).toBe(canonicalPowershell);
    expect(statSync).not.toHaveBeenCalledWith(projectExecutable);
  });

  it('Returns unknown if the OS candidate is resolved to the actual project', async () => {
    const projectExecutable = join(tmpdir(), 'takt-project', 'powershell.exe');
    vi.mocked(realpathSync).mockImplementation((path) => String(path) === powershell ? projectExecutable : String(path));
    const { getProcessIdentity } = await import('../infra/task/process.js');

    expect(getProcessIdentity(otherPid)).toBeUndefined();
    expect(execFileSync).not.toHaveBeenCalled();
  });

  it.each([undefined, '', 'Windows'])('OS Routes %j deny before startup', async (root) => {
    vi.stubEnv('SystemRoot', root);
    const { getProcessIdentity } = await import('../infra/task/process.js');

    expect(getProcessIdentity(otherPid)).toBeUndefined();
    expect(execFileSync).not.toHaveBeenCalled();
  });

  it('If OS-side executable is not available, return unknown and re-recognize self-identification after recovery', async () => {
    vi.mocked(statSync).mockImplementation(() => { throw new Error('unavailable'); });
    const { getSelfProcessIdentity, getProcessIdentity } = await import('../infra/task/process.js');

    expect(getSelfProcessIdentity()).toBeUndefined();
    vi.mocked(statSync).mockReturnValue({ isFile: () => true } as Stats);
    vi.mocked(execFileSync).mockReturnValue(startTime);
    expect(getProcessIdentity(process.pid)).toEqual({ startTime });
    expect(execFileSync).toHaveBeenCalledTimes(1);
    expect(statSync).toHaveBeenCalledTimes(2);
  });

  it('Share the auto-pID’s start time with two helprs', async () => {
    vi.mocked(execFileSync).mockReturnValue(startTime);
    const { getProcessIdentity, getSelfProcessIdentity } = await import('../infra/task/process.js');

    expect(getSelfProcessIdentity()).toEqual({ startTime });
    expect(getProcessIdentity(process.pid)).toEqual({ startTime });
    expect(getSelfProcessIdentity()).toEqual({ startTime });
    expect(execFileSync).toHaveBeenCalledTimes(1);
    expect(vi.mocked(execFileSync).mock.calls[0]?.[1]).toContain(
      `(Get-Process -Id ${process.pid} -ErrorAction Stop).StartTime.ToUniversalTime().ToString('O')`,
    );
  });

  it('Another PID will be cross-referenced and detect start-time changes in the reusable PID', async () => {
    const nextStartTime = '2026-10-03T14:23:41.1234567Z';
    vi.mocked(execFileSync).mockReturnValueOnce(startTime).mockReturnValueOnce(nextStartTime);
    const { getProcessIdentity, sameProcessIdentity } = await import('../infra/task/process.js');

    const first = getProcessIdentity(otherPid);
    const second = getProcessIdentity(otherPid);
    expect(first).toEqual({ startTime });
    expect(second).toEqual({ startTime: nextStartTime });
    expect(sameProcessIdentity(first, second)).toBe(false);
    expect(execFileSync).toHaveBeenCalledTimes(2);
  });

  it.each([
    '', ' \r\n\t', 'unknown', 'Sat Oct 03 14:23:40 2026',
    '2026-10-03T14:23:40.123Z', '2026-10-03T14:23:40.1234567+00:00',
    '2026-13-03T14:23:40.1234567Z', '2026-10-03T24:23:40.1234567Z',
    '2026-02-29T14:23:40.1234567Z', '2026-04-31T14:23:40.1234567Z',
    '1900-02-29T14:23:40.1234567Z', '0000-01-01T00:00:00.0000000Z',
    `${startTime}\n${startTime}`,
  ])('Specify UTC Output that can not be confirmed %j We don’t know', async (output) => {
    vi.mocked(execFileSync).mockReturnValue(output);
    const { getProcessIdentity } = await import('../infra/task/process.js');

    expect(getProcessIdentity(otherPid)).toBeUndefined();
  });

  it.each(['ENOENT', 'EACCES', 'ETIMEDOUT', 'process lookup failed'])('Failure of inquiry %s is unknown and not substitute', async (code) => {
    vi.mocked(execFileSync).mockImplementation(() => { throw Object.assign(new Error(code), { code }); });
    const { getProcessIdentity } = await import('../infra/task/process.js');

    expect(getProcessIdentity(otherPid)).toBeUndefined();
    expect(execFileSync).toHaveBeenCalledTimes(1);
  });

  it('If self-discerning fails, re-fetch in the next test and cache only success values', async () => {
    vi.mocked(execFileSync).mockImplementation(() => { throw new Error('lookup failed'); });
    const { getSelfProcessIdentity, getProcessIdentity, sameProcessIdentity } = await import('../infra/task/process.js');

    expect(getSelfProcessIdentity()).toBeUndefined();
    expect(sameProcessIdentity(undefined, undefined)).toBe(false);
    vi.mocked(execFileSync).mockReturnValue(startTime);
    expect(getProcessIdentity(process.pid)).toEqual({ startTime });
    expect(getSelfProcessIdentity()).toEqual({ startTime });
    expect(execFileSync).toHaveBeenCalledTimes(2);
    expect(sameProcessIdentity({ startTime }, undefined)).toBe(false);
    expect(sameProcessIdentity(undefined, { startTime })).toBe(false);
    expect(sameProcessIdentity({ startTime }, { startTime })).toBe(true);
  });

  it.each([0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])('Invalid PID %s not inquiry', async (pid) => {
    const { getProcessIdentity } = await import('../infra/task/process.js');

    expect(getProcessIdentity(pid)).toBeUndefined();
    expect(execFileSync).not.toHaveBeenCalled();
  });
});

describe('Unix Process ID', () => {
  const boot = '550e8400-e29b-41d4-a716-446655440000';
  const darwinOutput = 'Sun Oct  4 10:28:57 2026';
  const darwinTime = `darwin-start-v2:${Date.UTC(2026, 9, 4, 10, 28, 57) / 1000}`;
  const linuxTime = `linux-start-v3:${boot}:123450`;
  function linuxStat(pid = otherPid, ticks = '123450'): string {
    return `${pid} (name with ) parentheses) S ${Array(18).fill('0').join(' ')} ${ticks} 0 0\n`;
  }
  function select(platform: 'darwin' | 'linux') {
    vi.spyOn(process, 'platform', 'get').mockReturnValue(platform);
    vi.mocked(execFileSync).mockReturnValue(darwinOutput);
    vi.mocked(readFileSync).mockImplementation((path) => String(path).endsWith('boot_id') ? boot : linuxStat(Number(String(path).split('/')[2])));
  }

  it.each(['darwin', 'linux'] as const)('%s - Only FD None PID Detect reuse at the start time of', async (platform) => {
    select(platform);
    const { getProcessIdentity, sameProcessIdentity, hasProcessIdentityMismatch } = await import('../infra/task/process.js');
    const first = getProcessIdentity(otherPid);
    const restored = JSON.parse(JSON.stringify(first));
    vi.mocked(execFileSync).mockReturnValue('Sun Oct  4 10:28:58 2026');
    vi.mocked(readFileSync).mockImplementation((path) => String(path).endsWith('boot_id') ? boot : linuxStat(otherPid, '123451'));
    const second = getProcessIdentity(otherPid);
    expect(first).toEqual({ startTime: platform === 'darwin' ? darwinTime : linuxTime });
    expect(sameProcessIdentity(first, restored)).toBe(true);
    expect(hasProcessIdentityMismatch(first, restored)).toBe(false);
    expect(sameProcessIdentity(first, second)).toBe(false);
    expect(hasProcessIdentityMismatch(first, second)).toBe(true);
  });

  it.each(['darwin', 'linux'] as const)('%s holds the same value in iteration and self-inquiry', async (platform) => {
    select(platform);
    const { getProcessIdentity, getSelfProcessIdentity, sameProcessIdentity } = await import('../infra/task/process.js');
    const first = getProcessIdentity(otherPid);
    expect(sameProcessIdentity(first, getProcessIdentity(otherPid))).toBe(true);
    expect(sameProcessIdentity(getSelfProcessIdentity(), getProcessIdentity(process.pid))).toBe(true);
    const calls = platform === 'darwin' ? execFileSync : readFileSync;
    const count = vi.mocked(calls).mock.calls.length;
    getSelfProcessIdentity();
    expect(vi.mocked(calls).mock.calls.length).toBe(count);
    if (platform === 'darwin') expect(execFileSync).toHaveBeenCalledWith('/bin/ps', ['-p', String(otherPid), '-o', 'lstart='], {
      ...inspectionOptions, timeout: 1_000, env: { ...process.env, LC_ALL: 'C', TZ: 'UTC0' },
    });
    else {
      expect(readFileSync).toHaveBeenCalledWith('/proc/sys/kernel/random/boot_id', 'utf8');
      expect(readFileSync).toHaveBeenCalledWith(`/proc/${otherPid}/stat`, 'utf8');
    }
  });

  it('The Dalwin interview will hold the call locale and date and time environment', async () => {
    select('darwin');
    vi.stubEnv('LC_ALL', 'ja_JP.UTF-8'); vi.stubEnv('TZ', 'JST-9');
    const { getProcessIdentity } = await import('../infra/task/process.js');
    expect(getProcessIdentity(otherPid)).toEqual({ startTime: darwinTime });
    expect(execFileSync).toHaveBeenCalledWith('/bin/ps', expect.any(Array), expect.objectContaining({
      env: expect.objectContaining({ LC_ALL: 'C', TZ: 'UTC0' }),
    }));
  });

  it.each(['', 'unknown', 'Day 10/ 4 19:28:57 2026', 'Sun Feb 29 10:28:57 2026',
    'Sun Oct  4 24:28:57 2026', 'Mon Oct  4 10:28:57 2026', `${darwinOutput}\n${darwinOutput}`])('Darwin Unauthorized acquisition value %j to be unknown', async (output) => {
    select('darwin');
    vi.mocked(execFileSync).mockReturnValue(output);
    const { getProcessIdentity } = await import('../infra/task/process.js');
    expect(getProcessIdentity(otherPid)).toBeUndefined();
  });

  it.each(['boot', 'pid', 'truncated', 'negative', 'overflow'] as const)('Linux Unauthorized acquisition of: %s', async (change) => {
    select('linux');
    vi.mocked(readFileSync).mockImplementation((path) => String(path).endsWith('boot_id')
      ? change === 'boot' ? 'unknown' : boot
      : change === 'pid' ? linuxStat(otherPid + 1)
        : change === 'truncated' ? `${otherPid} (name) S 0`
          : linuxStat(otherPid, change === 'negative' ? '-1' : change === 'overflow' ? '18446744073709551616' : '123450'));
    const { getProcessIdentity } = await import('../infra/task/process.js');
    expect(getProcessIdentity(otherPid)).toBeUndefined();
  });
  it('Linux does not deal with the same process after and after restarting', async () => {
    select('linux');
    const { getProcessIdentity, sameProcessIdentity, hasProcessIdentityMismatch } = await import('../infra/task/process.js');
    const first = getProcessIdentity(otherPid);
    vi.mocked(readFileSync).mockImplementation((path) => String(path).endsWith('boot_id') ? boot.replace('0000', '0001') : linuxStat());
    const second = getProcessIdentity(otherPid);
    expect(sameProcessIdentity(first, second)).toBe(false);
    expect(hasProcessIdentityMismatch(first, second)).toBe(true);
  });

  it.each([
    'ps-lstart-utc-v1:Sun Oct  4 10:28:57 2026', 'Day 10/ 4 19:28:57 2026', 'unknown',
    'darwin-start-v1:1791244800:100000', 'darwin-start-v2:0', 'darwin-start-v2:01791244800',
    'darwin-start-v2:1791244800\n', `linux-start-v1:${boot}:123450`,
    `linux-start-v2:${boot}:123450:650e8400-e29b-41d4-a716-446655440001`,
    `${linuxTime}\n`, `linux-start-v3:${boot}:18446744073709551616`,
    '2026-02-29T14:23:40.1234567Z', `${startTime}\n`,
  ])('Old format, fraudulent value %j does not prove matching or unmatched', async (invalid) => {
    const { sameProcessIdentity, hasProcessIdentityMismatch } = await import('../infra/task/process.js');
    expect(sameProcessIdentity({ startTime: invalid }, { startTime: invalid })).toBe(false);
    for (const valid of [darwinTime, linuxTime, startTime]) {
      expect(hasProcessIdentityMismatch({ startTime: invalid }, { startTime: valid })).toBe(false);
      expect(hasProcessIdentityMismatch({ startTime: valid }, { startTime: invalid })).toBe(false);
    }
  });
  it('Different OS formats don’t deal with them as relatively incompatible', async () => {
    const { hasProcessIdentityMismatch } = await import('../infra/task/process.js');
    expect(hasProcessIdentityMismatch({ startTime: darwinTime }, { startTime: linuxTime })).toBe(false);
  });
  it.each(['darwin', 'linux'] as const)('%s Getting Failed Not Known', async (platform) => {
    select(platform);
    vi.mocked(execFileSync).mockImplementation(() => { throw new Error('unavailable'); });
    vi.mocked(readFileSync).mockImplementation(() => { throw new Error('unavailable'); });
    const { getProcessIdentity } = await import('../infra/task/process.js');
    expect(getProcessIdentity(otherPid)).toBeUndefined();
  });
  it('Unrecognized OS do not cross-reference', async () => {
    vi.spyOn(process, 'platform', 'get').mockReturnValue('freebsd');
    const { getProcessIdentity } = await import('../infra/task/process.js');
    expect(getProcessIdentity(otherPid)).toBeUndefined();
    expect(execFileSync).not.toHaveBeenCalled();
    expect(readFileSync).not.toHaveBeenCalled();
  });
});
