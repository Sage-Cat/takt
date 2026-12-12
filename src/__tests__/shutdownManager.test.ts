import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockWarn,
  mockError,
  mockBlankLine,
  mockGetLabel,
} = vi.hoisted(() => ({
  mockWarn: vi.fn(),
  mockError: vi.fn(),
  mockBlankLine: vi.fn(),
  mockGetLabel: vi.fn((key: string) => key),
}));

vi.mock('../shared/ui/index.js', () => ({
  warn: mockWarn,
  error: mockError,
  blankLine: mockBlankLine,
}));

vi.mock('../shared/i18n/index.js', () => ({
  getLabel: mockGetLabel,
}));

import { ShutdownManager } from '../features/tasks/execute/shutdownManager.js';

describe('ShutdownManager', () => {
  let savedSigintListeners: ((...args: unknown[]) => void)[];
  let originalShutdownTimeoutEnv: string | undefined;
  let originalNoTtyEnv: string | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    savedSigintListeners = process.rawListeners('SIGINT') as ((...args: unknown[]) => void)[];
    originalShutdownTimeoutEnv = process.env.TAKT_SHUTDOWN_TIMEOUT_MS;
    originalNoTtyEnv = process.env.TAKT_NO_TTY;
    delete process.env.TAKT_SHUTDOWN_TIMEOUT_MS;
    delete process.env.TAKT_NO_TTY;
  });

  afterEach(() => {
    vi.useRealTimers();
    process.removeAllListeners('SIGINT');
    for (const listener of savedSigintListeners) {
      process.on('SIGINT', listener as NodeJS.SignalsListener);
    }
    if (originalShutdownTimeoutEnv === undefined) {
      delete process.env.TAKT_SHUTDOWN_TIMEOUT_MS;
    } else {
      process.env.TAKT_SHUTDOWN_TIMEOUT_MS = originalShutdownTimeoutEnv;
    }
    if (originalNoTtyEnv === undefined) {
      delete process.env.TAKT_NO_TTY;
    } else {
      process.env.TAKT_NO_TTY = originalNoTtyEnv;
    }
  });

  it('Call the same callback with SIGINT', () => {
    const onGraceful = vi.fn();
    const onForceKill = vi.fn();

    const manager = new ShutdownManager({
      callbacks: { onGraceful, onForceKill },
      gracefulTimeoutMs: 1_000,
    });
    manager.install();

    const listeners = process.rawListeners('SIGINT') as Array<() => void>;
    listeners[listeners.length - 1]!();

    expect(onGraceful).toHaveBeenCalledTimes(1);
    expect(onForceKill).not.toHaveBeenCalled();

    manager.cleanup();
  });

  it('We’re going to go through all of the elements in the list', () => {
    vi.useFakeTimers();
    const onGraceful = vi.fn();
    const onForceKill = vi.fn();

    const manager = new ShutdownManager({
      callbacks: { onGraceful, onForceKill },
      gracefulTimeoutMs: 50,
    });
    manager.install();

    const listeners = process.rawListeners('SIGINT') as Array<() => void>;
    listeners[listeners.length - 1]!();
    vi.advanceTimersByTime(50);

    expect(onGraceful).toHaveBeenCalledTimes(1);
    expect(onForceKill).toHaveBeenCalledTimes(1);

    manager.cleanup();
  });

  it('The next time I call the post call, I’ll call the second SIGINT', () => {
    vi.useFakeTimers();
    const onGraceful = vi.fn();
    const onForceKill = vi.fn();

    const manager = new ShutdownManager({
      callbacks: { onGraceful, onForceKill },
      gracefulTimeoutMs: 10_000,
    });
    manager.install();

    const listeners = process.rawListeners('SIGINT') as Array<() => void>;
    const handler = listeners[listeners.length - 1]!;
    handler();
    handler();
    vi.advanceTimersByTime(10_000);

    expect(onGraceful).toHaveBeenCalledTimes(1);
    expect(onForceKill).toHaveBeenCalledTimes(1);

    manager.cleanup();
  });

  it('Use 10000ms in normal mode for unset environment variables', () => {
    vi.useFakeTimers();
    const onGraceful = vi.fn();
    const onForceKill = vi.fn();

    const manager = new ShutdownManager({
      callbacks: { onGraceful, onForceKill },
    });
    manager.install();

    const listeners = process.rawListeners('SIGINT') as Array<() => void>;
    listeners[listeners.length - 1]!();

    vi.advanceTimersByTime(9_999);
    expect(onForceKill).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onForceKill).toHaveBeenCalledTimes(1);

    manager.cleanup();
  });

  it('Use default 5_000ms for TAKT_NO_TTY=1', () => {
    vi.useFakeTimers();
    process.env.TAKT_NO_TTY = '1';
    const onGraceful = vi.fn();
    const onForceKill = vi.fn();

    const manager = new ShutdownManager({
      callbacks: { onGraceful, onForceKill },
    });
    manager.install();

    const listeners = process.rawListeners('SIGINT') as Array<() => void>;
    listeners[listeners.length - 1]!();

    vi.advanceTimersByTime(4_999);
    expect(onForceKill).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onForceKill).toHaveBeenCalledTimes(1);

    manager.cleanup();
  });

  it('We’re going to use the value of the variable', () => {
    vi.useFakeTimers();
    process.env.TAKT_SHUTDOWN_TIMEOUT_MS = '25';
    const onGraceful = vi.fn();
    const onForceKill = vi.fn();

    const manager = new ShutdownManager({
      callbacks: { onGraceful, onForceKill },
    });
    manager.install();

    const listeners = process.rawListeners('SIGINT') as Array<() => void>;
    listeners[listeners.length - 1]!();

    vi.advanceTimersByTime(24);
    expect(onForceKill).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onForceKill).toHaveBeenCalledTimes(1);

    manager.cleanup();
  });

  it('Bad environment variable number', () => {
    process.env.TAKT_SHUTDOWN_TIMEOUT_MS = '0';

    expect(
      () =>
        new ShutdownManager({
          callbacks: { onGraceful: vi.fn(), onForceKill: vi.fn() },
        }),
    ).toThrowError('TAKT_SHUTDOWN_TIMEOUT_MS must be a positive integer');
  });
});
