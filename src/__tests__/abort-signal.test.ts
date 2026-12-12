import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildAbortSignal, buildInactivityAbortSignal } from '../core/workflow/engine/abort-signal.js';
import { recordWorkflowStepProviderEventActivity } from '../core/workflow/engine/step-deadline.js';
import { STALE_IN_FLIGHT_TOOL_FACTOR } from '../shared/types/provider-deadline.js';

describe('buildAbortSignal', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('We’re going to have to do something about it', () => {
    const { signal, dispose } = buildAbortSignal(100, undefined);

    expect(signal.aborted).toBe(false);
    vi.advanceTimersByTime(100);
    expect(signal.aborted).toBe(true);
    expect(signal.reason).toBeInstanceOf(Error);
    expect((signal.reason as Error).message).toBe('Part timeout after 100ms');

    dispose();
  });

  it('When a parent signal is sent back, it’s transmitted to a child signal', () => {
    const parent = new AbortController();
    const { signal, dispose } = buildAbortSignal(1000, parent.signal);
    const reason = new Error('parent aborted');

    parent.abort(reason);

    expect(signal.aborted).toBe(true);
    expect(signal.reason).toBe(reason);

    dispose();
  });

  it('Release the timer and the pro-resner at depose', () => {
    const parent = new AbortController();
    const addSpy = vi.spyOn(parent.signal, 'addEventListener');
    const removeSpy = vi.spyOn(parent.signal, 'removeEventListener');
    const { signal, dispose } = buildAbortSignal(100, parent.signal);

    expect(addSpy).toHaveBeenCalledTimes(1);

    dispose();
    vi.advanceTimersByTime(200);

    expect(signal.aborted).toBe(false);
    expect(removeSpy).toHaveBeenCalledTimes(1);
  });

  it('If the parent signal’s already abreasted, I’ll send it to you immediately', () => {
    const parent = new AbortController();
    const reason = new Error('already aborted');
    const addSpy = vi.spyOn(parent.signal, 'addEventListener');
    parent.abort(reason);

    const { signal, dispose } = buildAbortSignal(1000, parent.signal);

    expect(signal.aborted).toBe(true);
    expect(signal.reason).toBe(reason);
    expect(addSpy).not.toHaveBeenCalled();

    dispose();
  });
});

describe('buildInactivityAbortSignal', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('resumes the provider timeout after the suspended operation settles', async () => {
    const deadline = buildInactivityAbortSignal(100, undefined);
    vi.advanceTimersByTime(90);

    await deadline.runWithoutInactivityTimeout(async () => {
      deadline.recordActivity();
      await vi.advanceTimersByTimeAsync(300);
      expect(deadline.signal.aborted).toBe(false);
    });

    vi.advanceTimersByTime(99);
    expect(deadline.signal.aborted).toBe(false);
    vi.advanceTimersByTime(1);
    expect(deadline.signal.aborted).toBe(true);
    deadline.dispose();
  });

  it('propagates parent cancellation during the suspended operation', async () => {
    const parent = new AbortController();
    const deadline = buildInactivityAbortSignal(100, parent.signal);
    const reason = new Error('workflow cancelled');

    await expect(deadline.runWithoutInactivityTimeout(async () => {
      parent.abort(reason);
      deadline.signal.throwIfAborted();
    })).rejects.toBe(reason);
    expect(vi.getTimerCount()).toBe(0);
    deadline.dispose();
  });

  it('Every activity has an unreported expiration date', () => {
    const deadline = buildInactivityAbortSignal(100, undefined);

    vi.advanceTimersByTime(90);
    deadline.recordActivity();
    vi.advanceTimersByTime(90);
    expect(deadline.signal.aborted).toBe(false);

    vi.advanceTimersByTime(10);
    expect(deadline.signal.aborted).toBe(true);
    expect((deadline.signal.reason as Error).message).toBe('Part timeout after 100ms');
    deadline.dispose();
  });

  it('In-flight tool', () => {
    const timeoutMs = 100;
    const deadline = buildInactivityAbortSignal(timeoutMs, undefined);

    deadline.recordActivity({
      kind: 'tool_started',
      executionUnitKey: 'step',
      toolCallKey: 'step\0tool-1',
    });
    vi.advanceTimersByTime(timeoutMs);
    expect(deadline.signal.aborted).toBe(false);

    vi.advanceTimersByTime(timeoutMs * (STALE_IN_FLIGHT_TOOL_FACTOR - 1) - 1);
    expect(deadline.signal.aborted).toBe(false);
    vi.advanceTimersByTime(1);
    expect(deadline.signal.aborted).toBe(true);
    expect((deadline.signal.reason as Error).message).toBe('Part timeout after 100ms');
    deadline.dispose();
  });

  it('When the tool ends, resume the normal no-repair', () => {
    const deadline = buildInactivityAbortSignal(100, undefined);

    recordWorkflowStepProviderEventActivity(deadline.recordActivity, 'step', {
      type: 'tool_use',
      data: { tool: 'Bash', input: {}, id: 'tool-1' },
    });
    vi.advanceTimersByTime(150);
    recordWorkflowStepProviderEventActivity(deadline.recordActivity, 'step', {
      type: 'tool_result',
      data: { id: 'tool-1', content: 'done', isError: false },
    });
    vi.advanceTimersByTime(99);
    expect(deadline.signal.aborted).toBe(false);
    vi.advanceTimersByTime(1);
    expect(deadline.signal.aborted).toBe(true);
    deadline.dispose();
  });

  it('Discard only unfinished tool of the array on exit', () => {
    const deadline = buildInactivityAbortSignal(100, undefined);

    deadline.recordActivity({
      kind: 'tool_started',
      executionUnitKey: 'part-a',
      toolCallKey: 'part-a\0tool-1',
    });
    deadline.recordActivity({
      kind: 'tool_started',
      executionUnitKey: 'part-b',
      toolCallKey: 'part-b\0tool-1',
    });
    vi.advanceTimersByTime(50);
    deadline.recordActivity({ kind: 'execution_unit_finished', executionUnitKey: 'part-a' });
    vi.advanceTimersByTime(100);
    expect(deadline.signal.aborted).toBe(false);

    deadline.recordActivity({ kind: 'execution_unit_finished', executionUnitKey: 'part-b' });
    vi.advanceTimersByTime(99);
    expect(deadline.signal.aborted).toBe(false);
    vi.advanceTimersByTime(1);
    expect(deadline.signal.aborted).toBe(true);
    deadline.dispose();
  });

  it('Discard the missing tool state on the new start and rescind the normal time limit', () => {
    const deadline = buildInactivityAbortSignal(100, undefined);

    deadline.recordActivity({
      kind: 'tool_started',
      executionUnitKey: 'step',
      toolCallKey: 'step\0tool-1',
    });
    vi.advanceTimersByTime(90);
    deadline.recordActivity({ kind: 'attempt_started' });
    vi.advanceTimersByTime(99);
    expect(deadline.signal.aborted).toBe(false);
    vi.advanceTimersByTime(1);
    expect(deadline.signal.aborted).toBe(true);
    deadline.dispose();
  });

  it('Do not unscramble the in-light tool at the start of separate arrays', () => {
    const timeoutMs = 100;
    const deadline = buildInactivityAbortSignal(timeoutMs, undefined);

    deadline.recordActivity({
      kind: 'tool_started',
      executionUnitKey: 'part-a',
      toolCallKey: 'part-a\0tool-1',
    });
    vi.advanceTimersByTime(90);
    deadline.recordActivity({ kind: 'attempt_started', executionUnitKey: 'part-b' });
    vi.advanceTimersByTime(timeoutMs);
    expect(deadline.signal.aborted).toBe(false);

    vi.advanceTimersByTime(timeoutMs * (STALE_IN_FLIGHT_TOOL_FACTOR - 1) - 90);
    expect(deadline.signal.aborted).toBe(true);
    deadline.dispose();
  });
});
