import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { debugMock, createLoggerMock } = vi.hoisted(() => ({
  debugMock: vi.fn(),
  createLoggerMock: vi.fn(),
}));

createLoggerMock.mockImplementation(() => ({
  debug: debugMock,
  info: vi.fn(),
  error: vi.fn(),
}));

vi.mock('../shared/utils/debug.js', () => ({
  createLogger: createLoggerMock,
}));

import { createStreamDiagnostics } from '../shared/utils/streamDiagnostics.js';

describe('createStreamDiagnostics', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-02-11T12:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should log connected event with elapsedMs', () => {
    // Given: Diagnosis Object
    const diagnostics = createStreamDiagnostics('component', { runId: 'r1' });

    // When: Notify connection completion
    diagnostics.onConnected();

    // Then: elapsedMs If you have a bug report, it’s going to print out the debug log containing it
    expect(debugMock).toHaveBeenCalledWith('Stream connected', {
      runId: 'r1',
      elapsedMs: 0,
    });
  });

  it('should log first event only once even when called twice', () => {
    // Given: Diagnosis Object
    const diagnostics = createStreamDiagnostics('component', { runId: 'r2' });

    // When: Notification twice
    diagnostics.onFirstEvent('event-a');
    diagnostics.onFirstEvent('event-b');

    // The first log only works once
    expect(debugMock).toHaveBeenCalledTimes(1);
    expect(debugMock).toHaveBeenCalledWith('Stream first event', {
      runId: 'r2',
      firstEventType: 'event-a',
      elapsedMs: 0,
    });
  });

  it('should include eventCount and durationMs on completion', () => {
    // Given: Diagnostic object with multiple events
    const diagnostics = createStreamDiagnostics('component', { runId: 'r3' });
    diagnostics.onConnected();
    diagnostics.onEvent('turn.started');
    vi.advanceTimersByTime(120);
    diagnostics.onEvent('turn.completed');
    vi.advanceTimersByTime(80);

    // When: Do finish notice
    diagnostics.onCompleted('normal', 'done');

    // Then: Complete log containing collection information will be printed
    expect(debugMock).toHaveBeenLastCalledWith('Stream completed', {
      runId: 'r3',
      reason: 'normal',
      detail: 'done',
      eventCount: 2,
      lastEventType: 'turn.completed',
      durationMs: 200,
      connected: true,
      iterationStarted: false,
    });
  });

  it('should increment eventCount and use it in stream error log', () => {
    // Given: 1 event-processed diagnostic object
    const diagnostics = createStreamDiagnostics('component', { runId: 'r4' });
    diagnostics.onEvent('turn.started');

    // When: Notify stream error
    diagnostics.onStreamError('turn.failed', 'failed');

    // Then: eventCount is reflected in the error log
    expect(debugMock).toHaveBeenLastCalledWith('Stream error event', {
      runId: 'r4',
      eventType: 'turn.failed',
      message: 'failed',
      eventCount: 1,
    });
  });
});
