import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('chalk', () => {
  const passthrough = (value: string) => value;
  const bold = Object.assign((value: string) => value, {
    cyan: (value: string) => value,
  });

  return {
    default: {
      gray: passthrough,
      blue: passthrough,
      yellow: passthrough,
      red: passthrough,
      green: passthrough,
      white: passthrough,
      bold,
    },
  };
});

import { LogManager } from '../shared/ui/LogManager.js';

describe('LogManager', () => {
  beforeEach(() => {
    // Given: Do not share a singleton state between tests
    LogManager.resetInstance();
    vi.clearAllMocks();
  });

  it('should filter by info level as debug=false, info=true, error=true', () => {
    // Given: Log level is in
    const manager = LogManager.getInstance();
    manager.setLogLevel('info');

    // When: Evaluate the output of each level
    const debugResult = manager.shouldLog('debug');
    const infoResult = manager.shouldLog('info');
    const errorResult = manager.shouldLog('error');

    // Then: Filtering based on include applies
    expect(debugResult).toBe(false);
    expect(infoResult).toBe(true);
    expect(errorResult).toBe(true);
  });

  it('should reflect level change after setLogLevel', () => {
    // Given: Initial level convfo)
    const manager = LogManager.getInstance();

    // When: Change to non level
    manager.setLogLevel('warn');

    // Then:info will be suppressed and we'll be the output.
    expect(manager.shouldLog('info')).toBe(false);
    expect(manager.shouldLog('warn')).toBe(true);
  });

  it('should clear singleton state when resetInstance is called', () => {
    // Given: modified instance to error level
    const first = LogManager.getInstance();
    first.setLogLevel('error');
    expect(first.shouldLog('info')).toBe(false);

    // When: Reset singleton and get it back
    LogManager.resetInstance();
    const second = LogManager.getInstance();

    // The new instance goes back to the initial level
    expect(second.shouldLog('info')).toBe(true);
  });
});
