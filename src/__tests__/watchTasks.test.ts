vi.mock('../infra/goals/events.js', () => ({ saveManagerEvent: vi.fn() }));
vi.mock('../infra/task/store.js', () => ({ TaskStore: class { read() { return { tasks: [] }; } } }));
import { beforeEach,describe,expect,it,vi } from 'vitest';
import type { runWithWorkerPool as RunWithWorkerPool } from '../features/tasks/execute/parallelExecution.js';

const mocks = vi.hoisted(() => ({
  failInterruptedRunningTasks: vi.fn(),
  getTasksFilePath: vi.fn(() => '/project/.takt/tasks.yaml'),
  claimNextTasks: vi.fn(() => []),
  runWithWorkerPool: vi.fn<typeof RunWithWorkerPool>(),
  resolveWorkflowConfigValues: vi.fn(),
  header: vi.fn(),
  status: vi.fn(),
  notifySuccess: vi.fn(),
  notifyError: vi.fn(),
  sendSlackNotification: vi.fn(),
}));

vi.mock('../infra/task/index.js', () => ({
  TaskRunner: vi.fn().mockImplementation(function () {
    return {
      failInterruptedRunningTasks: mocks.failInterruptedRunningTasks,
      listTaskStateItems: vi.fn(() => []),
      getTasksFilePath: mocks.getTasksFilePath,
      claimNextTasks: mocks.claimNextTasks,
    };
  }),
}));

vi.mock('../features/tasks/execute/parallelExecution.js', () => ({
  runWithWorkerPool: mocks.runWithWorkerPool,
}));
vi.mock('../features/tasks/execute/forceShutdown.js', () => ({
  forceExitAfterOpenCodeCleanup: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../features/manager/autoRun.js', () => ({ ensureManagerRun: vi.fn(async () => {}) }));
vi.mock('../infra/task/project-execution-lock.js', () => ({
  acquireProjectExecutionLock: vi.fn(() => ({
    owner: { ownerId: 'watch-test-owner', pid: process.pid, kind: 'watch', state: 'starting',
      processIdentity: { startTime: 'test-process-start' } },
    updateState: vi.fn(), release: vi.fn(),
  })),
}));
vi.mock('../infra/config/index.js', () => ({
  resolveWorkflowConfigValues: mocks.resolveWorkflowConfigValues,
}));
vi.mock('../shared/ui/index.js', () => ({
  header: mocks.header, status: mocks.status,
  info: vi.fn(), warn: vi.fn(), error: vi.fn(), success: vi.fn(), blankLine: vi.fn(),
}));
vi.mock('../shared/utils/index.js', () => ({
  notifySuccess: mocks.notifySuccess,
  notifyError: mocks.notifyError,
  sendSlackNotification: mocks.sendSlackNotification,
  createLogger: () => ({ trace: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), enter: vi.fn(), exit: vi.fn() }),
}));

import { watchTasks } from '../features/tasks/watch/index.js';

describe('watchTasks', () => {
  async function finishWatch(taskSuccess: boolean): Promise<void> {
    mocks.runWithWorkerPool.mockResolvedValue({
      success: taskSuccess ? 1 : 0, fail: taskSuccess ? 0 : 1, executedTaskNames: ['task-1'],
    });
    await watchTasks('/project');
  }

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.failInterruptedRunningTasks.mockReturnValue(0);
    mocks.runWithWorkerPool.mockResolvedValue({ success: 1, fail: 0, executedTaskNames: ['task-1'] });
    mocks.resolveWorkflowConfigValues.mockReset().mockReturnValue({
      concurrency: 3, taskPollIntervalMs: 900, autoRequeueMaxAttempts: 2, ignoreExceed: false,
    });
  });

  it('Even an empty initial queue will pass the resolved settings to the worker pop share with run', async () => {
    await watchTasks('/project');

    expect(mocks.runWithWorkerPool).toHaveBeenCalledTimes(1);
    const args = mocks.runWithWorkerPool.mock.calls[0]!;
    expect(args[0]).toEqual(expect.objectContaining({ claimNextTasks: mocks.claimNextTasks }));
    expect(args[1]).toEqual([]);
    expect(args[2]).toBe(3);
    expect(args[3]).toBe('/project');
    expect(args[5]).toEqual(expect.objectContaining({ autoRequeueMaxAttempts: 2 }));
    expect(args[6]).toBe(900);
    expect(args[7]).toBe('watch');
  });

  it('Drops the suspended running task to failed on watch start and starts the ”lool”', async () => {
    mocks.failInterruptedRunningTasks.mockReturnValue(1);

    await watchTasks('/project');

    expect(mocks.failInterruptedRunningTasks).toHaveBeenCalledTimes(1);
    expect(mocks.runWithWorkerPool).toHaveBeenCalledTimes(1);
    expect(mocks.failInterruptedRunningTasks.mock.invocationCallOrder[0])
      .toBeLessThan(mocks.runWithWorkerPool.mock.invocationCallOrder[0]!);
  });

  it('If the configuration solution failed, then we don’t want to do the ”task” state change and the ”pool” start', async () => {
    const configError = new Error('Invalid config');
    mocks.resolveWorkflowConfigValues.mockImplementation(() => { throw configError; });

    await expect(watchTasks('/project')).rejects.toBe(configError);

    expect(mocks.failInterruptedRunningTasks).not.toHaveBeenCalled();
    expect(mocks.claimNextTasks).not.toHaveBeenCalled();
    expect(mocks.runWithWorkerPool).not.toHaveBeenCalled();
  });

  it.each([
    { configIgnoreExceed: true, cliIgnoreExceed: undefined, expected: true },
    { configIgnoreExceed: false, cliIgnoreExceed: true, expected: true },
    { configIgnoreExceed: false, cliIgnoreExceed: undefined, expected: undefined },
  ])('config=$configIgnoreExceed CLI=$cliIgnoreExceed  ignoreExceed  pool Convert to execution settings', async ({ configIgnoreExceed, cliIgnoreExceed, expected }) => {
    mocks.resolveWorkflowConfigValues.mockReturnValue({
      concurrency: 1, taskPollIntervalMs: 500, autoRequeueMaxAttempts: 0, ignoreExceed: configIgnoreExceed,
    });

    await watchTasks('/project', cliIgnoreExceed === undefined ? undefined : { ignoreExceed: cliIgnoreExceed });

    expect(mocks.runWithWorkerPool).toHaveBeenCalledTimes(1);
    expect(mocks.runWithWorkerPool.mock.calls[0]![5]?.ignoreIterationLimit).toBe(expected);
  });

  it('provider·model·source·autoStrategy Share pool Pass to', async () => {
    const overrides = {
      provider: 'codex', providerSource: 'cli', model: 'gpt-5', modelSource: 'cli', autoStrategy: 'balanced',
    } as const;

    await watchTasks('/project', { ...overrides, ignoreExceed: true });

    expect(mocks.runWithWorkerPool).toHaveBeenCalledTimes(1);
    expect(mocks.runWithWorkerPool.mock.calls[0]![4]).toEqual(overrides);
  });

  it.each([true, false])('Run Results success=%s But... watch Don’t count at the end', async (taskSuccess) => {
    await finishWatch(taskSuccess);

    expect(mocks.status).not.toHaveBeenCalled();
    const summaryHeaders = mocks.header.mock.calls.map(([value]) => String(value))
      .filter((value) => /summary/i.test(value));
    expect(summaryHeaders).toEqual([]);
  });

  it.each([true, false])('Run Results success=%s But... watch Close run Don’t call notification sounds', async (taskSuccess) => {
    await finishWatch(taskSuccess);

    expect(mocks.notifySuccess).not.toHaveBeenCalled();
    expect(mocks.notifyError).not.toHaveBeenCalled();
  });

  it.each([true, false])('Run Results success=%s But... watch Close Slack run Don’t send Summary', async (taskSuccess) => {
    await finishWatch(taskSuccess);

    expect(mocks.sendSlackNotification).not.toHaveBeenCalled();
  });
});
