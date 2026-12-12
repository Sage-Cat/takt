import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { goalId, goalRecord } from './helpers/goal-fixtures.js';
import {
  GoalAbortMonitor, GoalAbortedError, GoalPausedError, GoalNotAwaitingMergeError,
} from '../features/tasks/execute/goalAbortMonitor.js';
import { TaskStoppedError } from '../infra/task/taskStop.js';

const doubles = vi.hoisted(() => ({ get: vi.fn(), read: vi.fn(), error: vi.fn() }));
vi.mock('../infra/task/store.js', () => ({ TaskStore: class { read = doubles.read; } }));
vi.mock('../infra/goals/store.js', () => ({ GoalStore: class { getSync = doubles.get; } }));
vi.mock('../shared/utils/debug.js', () => ({ createLogger: () => ({ error: doubles.error }) }));

function awaitingMergeGoal() {
  const goal = goalRecord();
  return { ...goal, status: 'awaiting_merge' as const,
    completion: { goalBranch: goal.branch, goalSha: 'a'.repeat(40), targetBranch: goal.integrationBranch,
      targetSha: 'b'.repeat(40), summary: 'verified', instructions: [], humanChecks: 'Read the result',
      changeSummary: { filesChanged: 0, additions: 0, deletions: 0,
        files: [], truncated: false, totalsTruncated: false } } };
}

describe('GoalAbortMonitor', () => {
  let monitor: GoalAbortMonitor | undefined;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    doubles.get.mockReturnValue(goalRecord());
    doubles.read.mockReturnValue({ tasks: [] });
  });
  afterEach(() => { monitor?.stop(); monitor = undefined; vi.useRealTimers(); });

  it('If you change from waiting_merge to created during merge surveillance, stop only for reasons only', () => {
    doubles.get.mockReturnValue(awaitingMergeGoal());
    const controller = new AbortController();
    monitor = new GoalAbortMonitor('/project', goalId, controller,
      { taskName: 'task-a', executionId: 'run-a' }, { requireAwaitingMerge: true });
    vi.advanceTimersByTime(500);
    expect(controller.signal.aborted).toBe(false);

    doubles.get.mockReturnValue({ ...awaitingMergeGoal(), status: 'created' });
    vi.advanceTimersByTime(500);

    expect(controller.signal.aborted).toBe(true);
    expect(controller.signal.reason).toBeInstanceOf(GoalNotAwaitingMergeError);
    expect(controller.signal.reason.message).toContain(goalId);
    expect(controller.signal.reason.message).toContain('awaiting_merge');
    expect(controller.signal.reason.message).toContain('created');
    monitor.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['Cycle check', 'Clear'] as const)('We’re watching merges awaiting_merge from completed No interruption even if it changes%s)', (checkMethod) => {
    doubles.get.mockReturnValue(awaitingMergeGoal());
    const controller = new AbortController();
    monitor = new GoalAbortMonitor('/project', goalId, controller,
      { taskName: 'task-a', executionId: 'run-a' }, { requireAwaitingMerge: true });
    vi.advanceTimersByTime(500);
    expect(controller.signal.aborted).toBe(false);

    doubles.get.mockReturnValue({ ...awaitingMergeGoal(), status: 'completed' });
    if (checkMethod === 'Cycle check') vi.advanceTimersByTime(500);
    else monitor.check();

    expect(controller.signal.aborted).toBe(false);
    monitor.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('We will not stop while we’re monitoring merges if we’re still waiting', () => {
    doubles.get.mockReturnValue(awaitingMergeGoal());
    const controller = new AbortController();
    monitor = new GoalAbortMonitor('/project', goalId, controller,
      { taskName: 'task-a', executionId: 'run-a' }, { requireAwaitingMerge: true });
    vi.advanceTimersByTime(1500);
    expect(controller.signal.aborted).toBe(false);
  });

  it('Normally, monitoring a task will not stop even if it changes from a waiting_merge to created', () => {
    doubles.get.mockReturnValue(awaitingMergeGoal());
    const controller = new AbortController();
    monitor = new GoalAbortMonitor('/project', goalId, controller, { taskName: 'task-a', executionId: 'run-a' });
    doubles.get.mockReturnValue({ ...awaitingMergeGoal(), status: 'created' });
    vi.advanceTimersByTime(500);
    expect(controller.signal.aborted).toBe(false);
  });

  it('If you don’t have a goal, do not interrupt it without reading merge surveillance', () => {
    const controller = new AbortController();
    monitor = new GoalAbortMonitor('/project', undefined, controller,
      { taskName: 'task-a', executionId: 'run-a' }, { requireAwaitingMerge: true });
    vi.advanceTimersByTime(500);
    expect(controller.signal.aborted).toBe(false);
    expect(doubles.get).not.toHaveBeenCalled();
  });

  it.each(['paused', 'aborted'] as const)('Changes in status during merge monitoring and %s Keep the existing stop reason even if overlapped', (executionStatus) => {
    doubles.get.mockReturnValue(awaitingMergeGoal());
    const controller = new AbortController();
    monitor = new GoalAbortMonitor('/project', goalId, controller,
      { taskName: 'task-a', executionId: 'run-a' }, { requireAwaitingMerge: true });
    doubles.get.mockReturnValue({ ...awaitingMergeGoal(), status: 'created', executionStatus });
    vi.advanceTimersByTime(500);
    expect(controller.signal.reason).toBeInstanceOf(executionStatus === 'paused' ? GoalPausedError : GoalAbortedError);
  });

  it.each(['paused', 'aborted'] as const)('active from %s Notify as a reason to stop changes to', (status) => {
    const target = new AbortController();
    const other = new AbortController();
    monitor = new GoalAbortMonitor('/project', goalId, target, { taskName: 'task-a', executionId: 'run-a' });
    expect(doubles.get).toHaveBeenCalledWith(goalId);
    expect(target.signal.aborted).toBe(false);
    doubles.get.mockReturnValue({ ...goalRecord(), executionStatus: status });
    vi.advanceTimersByTime(500);
    expect(target.signal.reason).toBeInstanceOf(status === 'paused' ? GoalPausedError : GoalAbortedError);
    expect(target.signal.reason.message).toContain(goalId);
    expect(other.signal.aborted).toBe(false);
  });

  it.each(['paused', 'aborted'] as const)('At the start %s Stop the goal instantly', (status) => {
    doubles.get.mockReturnValue({ ...goalRecord(), executionStatus: status });
    const controller = new AbortController();
    monitor = new GoalAbortMonitor('/project', goalId, controller, { taskName: 'task-a', executionId: 'run-a' });
    expect(controller.signal.reason).toBeInstanceOf(status === 'paused' ? GoalPausedError : GoalAbortedError);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('observes a later unowned task stop without reading goals and releases its timer', () => {
    const controller = new AbortController();
    monitor = new GoalAbortMonitor('/project', undefined, controller, { taskName: 'task-a', executionId: 'run-a' });
    vi.advanceTimersByTime(500);
    expect(controller.signal.aborted).toBe(false);
    doubles.read.mockReturnValue({ tasks: [{ name: 'task-a', status: 'running',
      execution_id: 'run-a', stop_request: { execution_id: 'run-a' } }] });
    vi.advanceTimersByTime(500);
    expect(controller.signal.reason).toBeInstanceOf(TaskStoppedError);
    expect(doubles.get).not.toHaveBeenCalled();
    monitor.stop();
    const reads = doubles.read.mock.calls.length;
    vi.advanceTimersByTime(1000);
    expect(doubles.read).toHaveBeenCalledTimes(reads);
  });

  it('diagnoses a read failure and retries without treating it as an abort', () => {
    doubles.get.mockImplementationOnce(() => { throw new Error('read unavailable'); });
    const controller = new AbortController();
    monitor = new GoalAbortMonitor('/project', goalId, controller, { taskName: 'task-a', executionId: 'run-a' });
    expect(controller.signal.aborted).toBe(false);
    expect(doubles.error).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ goalId, error: 'read unavailable' }));
    doubles.get.mockReturnValue({ ...goalRecord(), executionStatus: 'aborted' });
    vi.advanceTimersByTime(500);
    expect(controller.signal.reason).toBeInstanceOf(GoalAbortedError);
  });

  it('stops reading after the execution owner releases the monitor', () => {
    const controller = new AbortController();
    monitor = new GoalAbortMonitor('/project', goalId, controller, { taskName: 'task-a', executionId: 'run-a' });
    monitor.stop();
    doubles.get.mockReturnValue({ ...goalRecord(), executionStatus: 'aborted' });
    vi.advanceTimersByTime(5000);
    expect(doubles.get).toHaveBeenCalledOnce();
    expect(controller.signal.aborted).toBe(false);
  });

  it('observes a new task request in the same monitor and leaves a sibling running', () => {
    const controller = new AbortController();
    const sibling = new AbortController();
    monitor = new GoalAbortMonitor('/project', goalId, controller, { taskName: 'task-a', executionId: 'run-a' });
    const other = new GoalAbortMonitor('/project', goalId, sibling, { taskName: 'task-b', executionId: 'run-b' });
    try {
      vi.advanceTimersByTime(500);
      expect(controller.signal.aborted).toBe(false);
      doubles.read.mockReturnValue({ tasks: [{ name: 'task-a', goal_id: goalId, status: 'running',
        execution_id: 'run-a', stop_request: { execution_id: 'run-a' } }] });
      vi.advanceTimersByTime(500);
      expect(controller.signal.reason).toBeInstanceOf(TaskStoppedError);
      expect(sibling.signal.aborted).toBe(false);
      const reads = doubles.read.mock.calls.length;
      monitor.stop(); other.stop();
      vi.advanceTimersByTime(1000);
      expect(doubles.read).toHaveBeenCalledTimes(reads);
    } finally { other.stop(); }
  });

  it.each([
    { goal_id: 'other-goal' }, { name: 'other-task' }, { execution_id: 'old-run' },
    { stop_request: { execution_id: 'old-run' } }, { status: 'failed' },
  ])('ignores a request outside its own running execution: %j', (changes) => {
    doubles.read.mockReturnValue({ tasks: [{ name: 'task-a', goal_id: goalId, status: 'running',
      execution_id: 'run-a', stop_request: { execution_id: 'run-a' }, ...changes }] });
    const controller = new AbortController();
    monitor = new GoalAbortMonitor('/project', goalId, controller, { taskName: 'task-a', executionId: 'run-a' });
    vi.advanceTimersByTime(500);
    expect(controller.signal.aborted).toBe(false);
  });

  it('retries task reads and still observes a task request when goal reads fail', () => {
    doubles.read.mockImplementationOnce(() => { throw new Error('task read unavailable'); });
    doubles.get.mockImplementation(() => { throw new Error('goal read unavailable'); });
    const controller = new AbortController();
    monitor = new GoalAbortMonitor('/project', goalId, controller, { taskName: 'task-a', executionId: 'run-a' });
    expect(controller.signal.aborted).toBe(false);
    expect(doubles.error).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ error: 'task read unavailable' }));
    doubles.read.mockReturnValue({ tasks: [{ name: 'task-a', goal_id: goalId, status: 'running',
      execution_id: 'run-a', stop_request: { execution_id: 'run-a' } }] });
    vi.advanceTimersByTime(500);
    expect(controller.signal.reason).toBeInstanceOf(TaskStoppedError);
  });
});
