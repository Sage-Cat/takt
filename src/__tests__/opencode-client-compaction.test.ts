vi.mock('../infra/managed-providers/loader.js', () => import('./helpers/managed-sdk.js'));
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOpenCodeServerStartMock } from './helpers/opencode-server-process-test-helpers.js';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { createOpencodeMock } = vi.hoisted(() => ({
  createOpencodeMock: vi.fn(),
}));

vi.mock('node:net', () => ({
  createServer: () => {
    const handlers = new Map<string, (...args: unknown[]) => void>();
    return {
      unref: vi.fn(),
      on: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
        handlers.set(event, handler);
      }),
      listen: vi.fn((_port: number, _host: string, callback: () => void) => {
        callback();
      }),
      address: vi.fn(() => ({ port: 62000 })),
      close: vi.fn((callback?: (err?: Error) => void) => callback?.()),
    };
  },
}));

vi.mock('../infra/opencode/server-process.js', () => ({
  startOpenCodeServer: createOpenCodeServerStartMock(createOpencodeMock),
}));

const { OpenCodeClient, resetSharedServer } = await import('../infra/opencode/client.js');

type SummarizeRequestOptions = {
  signal?: AbortSignal;
};

/**
 * return "a complete new mic" with single id for each summarize ()
 * Missex mok.
 *
 * Before and after summarize () the implementation always calls session.messages: existing
 * I'm going to show you how to complete the summary.
 * We're not going to test it again. We're going to test it.
 * Unable to show up, total timeout OPENCODE_SUMMARY_WAIT_TIMO_MS
 * And then we're going to have to wait until we get to the end of the program.
 * We're going to return early as we don't need a summary."
 * It's abnormal not to show up because it's not always a good idea to make "umary" without it
 * (It'll be handled.)
 * It wasn't the first time that I had ever seen anything like this.
 * Complete.
 */
function createAutoCompletingMessagesMock(): ReturnType<typeof vi.fn> {
  let counter = 0;
  return vi.fn().mockImplementation(async () => ({
    data: [{
      info: {
        id: `sum-${++counter}`,
        role: 'assistant',
        summary: true,
        time: { completed: counter },
      },
    }],
  }));
}

describe('OpenCodeClient compactSession', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetSharedServer();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('Given an existing session When compactSession runs Then it calls session.summarize with the SDK payload and abort signal', async () => {
    const sessionCreate = vi.fn().mockResolvedValue({ data: { id: 'new-session' } });
    const promptAsync = vi.fn().mockResolvedValue(undefined);
    const summarize = vi.fn().mockResolvedValue({ data: { id: 'session-1' } });
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn() },
        session: {
          create: sessionCreate,
          promptAsync,
          summarize,
          messages: createAutoCompletingMessagesMock(),
        },
        event: { subscribe: vi.fn() },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });
    const client = new OpenCodeClient();
    const abortController = new AbortController();

    await client.compactSession({
      cwd: '/repo',
      sessionId: 'session-1',
      model: 'opencode/big-pickle',
      abortSignal: abortController.signal,
      opencodeApiKey: 'test-key',
      childProcessEnv: {
        TAKT_OBSERVABILITY: '{"enabled":true}',
      },
    });

    expect(summarize).toHaveBeenCalledWith({
      sessionID: 'session-1',
      directory: '/repo',
      providerID: 'opencode',
      modelID: 'big-pickle',
    }, {
      signal: expect.any(AbortSignal),
    });
    const requestOptions = summarize.mock.calls[0]?.[1] as SummarizeRequestOptions;
    expect(requestOptions.signal).not.toBe(abortController.signal);
    expect(sessionCreate).not.toHaveBeenCalled();
    expect(promptAsync).not.toHaveBeenCalled();
  });

  it('Given an external context server When the context directory is removed Then the server still closes', async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'opencode-server-cleanup-'));
    try {
      const contextDirectory = join(tempRoot, 'context');
      mkdirSync(contextDirectory, { recursive: true });
      const normalizedContextDirectory = realpathSync(contextDirectory);
      const serverClose = vi.fn();
      createOpencodeMock.mockResolvedValue({
        client: {
          instance: { dispose: vi.fn() },
          session: {
            create: vi.fn(),
            promptAsync: vi.fn(),
            summarize: vi.fn(),
            messages: createAutoCompletingMessagesMock(),
          },
          event: { subscribe: vi.fn() },
          permission: { reply: vi.fn() },
        },
        server: { close: serverClose },
      });

      const { acquireOpenCodeClient, closeOpenCodeServersForExternalDirectories } = await import(
        '../infra/opencode/server-pool.js'
      );
      const acquired = await acquireOpenCodeClient(
        'opencode/big-pickle',
        undefined,
        undefined,
        undefined,
        'session-1',
        undefined,
        false,
        undefined,
        [normalizedContextDirectory],
      );
      acquired.release();

      rmSync(contextDirectory, { recursive: true, force: true });
      await closeOpenCodeServersForExternalDirectories([normalizedContextDirectory]);

      expect(serverClose).toHaveBeenCalledTimes(1);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('Given a workflow without a model When compactSession runs Then it resolves the session model before summarize', async () => {
    const summarize = vi.fn().mockResolvedValue({ data: { id: 'session-1' } });
    const resolveModel = vi.fn().mockResolvedValue({ providerID: 'opencode', modelID: 'runtime-default' });
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn() },
        resolveModel,
        session: {
          create: vi.fn(),
          promptAsync: vi.fn(),
          summarize,
          messages: createAutoCompletingMessagesMock(),
        },
        event: { subscribe: vi.fn() },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });

    await new OpenCodeClient().compactSession({
      cwd: '/repo',
      sessionId: 'session-1',
      allowDefaultModel: true,
    });

    expect(resolveModel).toHaveBeenCalledWith(
      { directory: '/repo', sessionID: 'session-1' },
      { signal: expect.any(AbortSignal) },
    );
    expect(summarize).toHaveBeenCalledWith({
      sessionID: 'session-1',
      directory: '/repo',
      providerID: 'opencode',
      modelID: 'runtime-default',
    }, { signal: expect.any(AbortSignal) });
    expect(createOpencodeMock.mock.calls[0]?.[0].config).not.toHaveProperty('model');
  });

  it('Given an invalid OpenCode model When compactSession runs Then it fails before calling the SDK', async () => {
    const summarize = vi.fn().mockResolvedValue({ data: { id: 'session-1' } });
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn() },
        session: {
          create: vi.fn(),
          promptAsync: vi.fn(),
          summarize,
          messages: vi.fn().mockResolvedValue({ data: [] }),
        },
        event: { subscribe: vi.fn() },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });
    const client = new OpenCodeClient();

    await expect(client.compactSession({
      cwd: '/repo',
      sessionId: 'session-1',
      model: 'big-pickle',
    })).rejects.toThrow("OpenCode model must be in 'provider/model' format");

    expect(summarize).not.toHaveBeenCalled();
  });

  it('Given external abort while summarize is running When compactSession runs Then it aborts the SDK signal immediately', async () => {
    const summarize = vi.fn()
      .mockImplementation((_payload: unknown, requestOptions: SummarizeRequestOptions) => {
        return new Promise<never>((_resolve, reject) => {
          requestOptions.signal?.addEventListener('abort', () => {
            reject(new Error('SDK summarize aborted'));
          });
        });
      });
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn() },
        session: {
          create: vi.fn(),
          promptAsync: vi.fn(),
          summarize,
          messages: vi.fn().mockResolvedValue({ data: [] }),
        },
        event: { subscribe: vi.fn() },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });
    const client = new OpenCodeClient();
    const abortController = new AbortController();

    const compactPromise = client.compactSession({
      cwd: '/repo',
      sessionId: 'session-1',
      model: 'opencode/big-pickle',
      abortSignal: abortController.signal,
    });

    await vi.waitFor(() => {
      expect(summarize).toHaveBeenCalledTimes(1);
    });
    const requestOptions = summarize.mock.calls[0]?.[1] as SummarizeRequestOptions;
    expect(requestOptions.signal).toBeDefined();
    expect(requestOptions.signal).not.toBe(abortController.signal);
    expect(requestOptions.signal?.aborted).toBe(false);

    const compactRejection = expect(compactPromise).rejects.toThrow('OpenCode execution aborted');
    abortController.abort();

    expect(requestOptions.signal?.aborted).toBe(true);
    await compactRejection;
  });

  it('Given a sibling session invalidates the shared server When compactSession is active Then compaction fails closed', async () => {
    const abortGate = (() => {
      let resolve!: (value: { data?: boolean }) => void;
      const promise = new Promise<{ data?: boolean }>((resolvePromise) => {
        resolve = resolvePromise;
      });
      return { promise, resolve };
    })();
    const messages = vi.fn().mockImplementation(
      (_payload: unknown, requestOptions: SummarizeRequestOptions) => new Promise<never>((_resolve, reject) => {
        requestOptions.signal?.addEventListener('abort', () => {
          reject(new Error('SDK messages aborted'));
        }, { once: true });
      }),
    );
    const promptAsync = vi.fn().mockResolvedValue(undefined);
    const abort = vi.fn().mockImplementation(() => abortGate.promise);
    const subscribe = vi.fn().mockResolvedValue({
      stream: (async function* () {
        for (const id of ['tool-part-1', 'tool-part-2']) {
          yield {
            type: 'message.part.updated',
            properties: {
              part: {
                id,
                sessionID: 'session-invalidating-compaction',
                type: 'tool',
                callID: id,
                tool: 'run',
                state: {
                  status: 'error',
                  input: {},
                  error: "Model tried to call unavailable tool 'run'. Available tools: bash, read.",
                },
              },
            },
          };
        }
      })(),
    });
    const serverClose = vi.fn();
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn() },
        session: {
          create: vi.fn(),
          promptAsync,
          abort,
          summarize: vi.fn(),
          messages,
        },
        event: { subscribe },
        permission: { reply: vi.fn() },
      },
      server: { close: serverClose },
    });
    const client = new OpenCodeClient();

    const compactPromise = client.compactSession({
      cwd: '/repo',
      sessionId: 'session-compacting',
      model: 'opencode/big-pickle',
    });
    await vi.waitFor(() => expect(messages).toHaveBeenCalledTimes(1));

    const invalidatingCall = client.call('coder', 'invalidate during compaction', {
      cwd: '/repo',
      model: 'opencode/big-pickle',
      sessionId: 'session-invalidating-compaction',
    });
    await vi.waitFor(() => expect(abort).toHaveBeenCalledTimes(1));
    abortGate.resolve({ data: false });

    await expect(invalidatingCall).resolves.toMatchObject({
      status: 'error',
      content: expect.stringContaining('OpenCode server session abort failed'),
    });
    await expect(compactPromise).rejects.toThrow('OpenCode server session abort failed');
    expect(serverClose).toHaveBeenCalledTimes(1);
  });

  it('Given final summary polling has resolved When the shared invalidation signal fires before compact returns Then compaction fails closed', async () => {
    const finalPoll = (() => {
      let resolve!: (value: { data: unknown[] }) => void;
      const promise = new Promise<{ data: unknown[] }>((resolvePromise) => {
        resolve = resolvePromise;
      });
      return { promise, resolve };
    })();
    let messagesCallCount = 0;
    const messages = vi.fn().mockImplementation(() => {
      messagesCallCount += 1;
      return messagesCallCount === 1
        ? Promise.resolve({ data: [] })
        : finalPoll.promise;
    });
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn() },
        session: {
          create: vi.fn(),
          promptAsync: vi.fn(),
          summarize: vi.fn().mockResolvedValue({ data: { id: 'session-compacting-final-poll' } }),
          messages,
        },
        event: { subscribe: vi.fn() },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });
    const originalAddEventListener = AbortSignal.prototype.addEventListener;
    let sharedInvalidationSignal: AbortSignal | undefined;
    const addEventListenerSpy = vi.spyOn(AbortSignal.prototype, 'addEventListener')
      .mockImplementation(function (this: AbortSignal, ...args: Parameters<AbortSignal['addEventListener']>) {
        if (args[0] === 'abort' && sharedInvalidationSignal === undefined) {
          sharedInvalidationSignal = this;
        }
        return originalAddEventListener.call(this, ...args);
      });

    try {
      const client = new OpenCodeClient();
      const compactPromise = client.compactSession({
        cwd: '/repo',
        sessionId: 'session-compacting-final-poll',
        model: 'opencode/big-pickle',
      });
      await vi.waitFor(() => expect(messages).toHaveBeenCalledTimes(2));
      expect(sharedInvalidationSignal).toBeDefined();

      const completedSummary = {
        info: {
          id: 'summary-final-poll',
          role: 'assistant',
          summary: true,
          time: { completed: 1 },
        },
      };
      finalPoll.resolve({
        get data(): unknown[] {
          Object.defineProperties(sharedInvalidationSignal!, {
            aborted: { configurable: true, value: true },
            reason: { configurable: true, value: new Error('server invalidated after final poll') },
          });
          sharedInvalidationSignal!.dispatchEvent(new Event('abort'));
          return [completedSummary];
        },
      });

      await expect(compactPromise).rejects.toThrow('OpenCode shared server is unavailable');
    } finally {
      addEventListenerSpy.mockRestore();
    }
  });

  it('Given a queued successor invalidates after compact completion When compactSession releases its lease Then it does not fail the completed compaction', async () => {
    const finalPoll = (() => {
      let resolve!: (value: { data: unknown[] }) => void;
      const promise = new Promise<{ data: unknown[] }>((resolvePromise) => {
        resolve = resolvePromise;
      });
      return { promise, resolve };
    })();
    let messagesCallCount = 0;
    const messages = vi.fn().mockImplementation(() => {
      messagesCallCount += 1;
      return messagesCallCount === 1 ? Promise.resolve({ data: [] }) : finalPoll.promise;
    });
    const abortGate = (() => {
      let resolve!: (value: { data?: boolean }) => void;
      const promise = new Promise<{ data?: boolean }>((resolvePromise) => {
        resolve = resolvePromise;
      });
      return { promise, resolve };
    })();
    const abort = vi.fn().mockImplementation(() => abortGate.promise);
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn() },
        session: {
          create: vi.fn(),
          promptAsync: vi.fn().mockResolvedValue(undefined),
          summarize: vi.fn().mockResolvedValue({ data: { id: 'session-compact-linearization' } }),
          messages,
          abort,
        },
        event: {
          subscribe: vi.fn().mockResolvedValue({
            stream: (async function* () {
              for (const id of ['tool-part-1', 'tool-part-2']) {
                yield {
                  type: 'message.part.updated',
                  properties: {
                    part: {
                      id,
                      sessionID: 'session-compact-linearization',
                      type: 'tool',
                      callID: id,
                      tool: 'run',
                      state: {
                        status: 'error',
                        input: {},
                        error: "Model tried to call unavailable tool 'run'. Available tools: bash, read.",
                      },
                    },
                  },
                };
              }
            })(),
          }),
        },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });
    const client = new OpenCodeClient();
    const compactPromise = client.compactSession({
      cwd: '/repo',
      sessionId: 'session-compact-linearization',
      model: 'opencode/big-pickle',
    });
    await vi.waitFor(() => expect(messages).toHaveBeenCalledTimes(2));

    const queuedCall = client.call('coder', 'invalidate after compact', {
      cwd: '/repo',
      sessionId: 'session-compact-linearization',
      model: 'opencode/big-pickle',
    });
    finalPoll.resolve({
      data: [{
        info: {
          id: 'summary-compact-linearization',
          role: 'assistant',
          summary: true,
          time: { completed: 1 },
        },
      }],
    });

    await vi.waitFor(() => expect(abort).toHaveBeenCalledTimes(1));
    abortGate.resolve({ data: false });

    await expect(compactPromise).resolves.toBeUndefined();
    await expect(queuedCall).resolves.toMatchObject({
      status: 'error',
      content: expect.stringContaining('OpenCode server session abort failed'),
    });
  });

  it('Given session summarize throws synchronously When compactSession fails Then it removes the external abort listener', async () => {
    const summarize = vi.fn()
      .mockImplementationOnce(() => {
        throw new Error('SDK summarize failed synchronously');
      })
      .mockResolvedValueOnce({ data: { id: 'session-2' } });
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn() },
        session: {
          create: vi.fn(),
          promptAsync: vi.fn(),
          summarize,
          messages: createAutoCompletingMessagesMock(),
        },
        event: { subscribe: vi.fn() },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });
    const client = new OpenCodeClient();
    const abortController = new AbortController();
    const addAbortListener = vi.spyOn(abortController.signal, 'addEventListener');
    const removeAbortListener = vi.spyOn(abortController.signal, 'removeEventListener');

    await expect(client.compactSession({
      cwd: '/repo',
      sessionId: 'session-1',
      model: 'opencode/big-pickle',
      abortSignal: abortController.signal,
    })).rejects.toThrow('SDK summarize failed synchronously');

    expect(addAbortListener).toHaveBeenCalledTimes(1);
    expect(removeAbortListener).toHaveBeenCalledTimes(1);
    expect(removeAbortListener).toHaveBeenCalledWith(
      'abort',
      addAbortListener.mock.calls[0]?.[1],
    );

    await client.compactSession({
      cwd: '/repo',
      sessionId: 'session-2',
      model: 'opencode/big-pickle',
      abortSignal: abortController.signal,
    });

    expect(summarize).toHaveBeenCalledTimes(2);
    expect(createOpencodeMock).toHaveBeenCalledTimes(1);
  });

  it('Given summarize exceeds the interaction timeout but completes before the compact deadline When compactSession runs Then it succeeds', async () => {
    vi.useFakeTimers();
    const summarize = vi.fn().mockImplementation(async () => new Promise((resolve) => {
      setTimeout(() => resolve({ data: { id: 'session-1' } }), 5001);
    }));
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn() },
        session: {
          create: vi.fn(),
          promptAsync: vi.fn(),
          summarize,
          messages: createAutoCompletingMessagesMock(),
        },
        event: { subscribe: vi.fn() },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });
    const client = new OpenCodeClient();
    const compactPromise = client.compactSession({
      cwd: '/repo',
      sessionId: 'session-1',
      model: 'opencode/big-pickle',
    });

    await vi.advanceTimersByTimeAsync(5000);
    expect(summarize).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);

    await expect(compactPromise).resolves.toBeUndefined();
  });

  it('Given compact reaches its single deadline while summarize is running When compactSession runs Then the SDK signal is aborted and its lease is released', async () => {
    const summarize = vi.fn()
      .mockResolvedValueOnce({ data: { id: 'session-0' } })
      .mockImplementationOnce((_payload: unknown, requestOptions: SummarizeRequestOptions) => {
        return new Promise<never>((_resolve, reject) => {
          requestOptions.signal?.addEventListener('abort', () => {
            reject(new Error('SDK summarize aborted'));
          });
        });
      });
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn() },
        session: {
          create: vi.fn(),
          promptAsync: vi.fn(),
          summarize,
          messages: createAutoCompletingMessagesMock(),
        },
        event: { subscribe: vi.fn() },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });
    const client = new OpenCodeClient();
    const abortController = new AbortController();

    await client.compactSession({
      cwd: '/repo',
      sessionId: 'session-0',
      model: 'opencode/big-pickle',
    });

    vi.useFakeTimers();
    const compactPromise = client.compactSession({
      cwd: '/repo',
      sessionId: 'session-1',
      model: 'opencode/big-pickle',
      abortSignal: abortController.signal,
    });
    // So let’s see summarize() Before collectExistingSummaryIds()(session.messages()
    // We're going to call summarize.
    // Via a microtask.setTimeout . ..not with you Promise Because it is a chain
    // We're not going to be affected by the fake timer.
    // Because we don't have enough waiting, we'll have enough flash.
    for (let i = 0; i < 20; i++) {
      await Promise.resolve();
    }

    expect(summarize).toHaveBeenCalledTimes(2);
    const requestOptions = summarize.mock.calls[1]?.[1] as SummarizeRequestOptions;
    expect(requestOptions.signal).toBeDefined();
    expect(requestOptions.signal).not.toBe(abortController.signal);
    expect(requestOptions.signal?.aborted).toBe(false);

    const compactRejection = expect(compactPromise).rejects.toThrow('OpenCode session summarize timed out');
    await vi.advanceTimersByTimeAsync(3 * 60 * 1000);

    expect(requestOptions.signal?.aborted).toBe(true);
    await compactRejection;

    summarize.mockResolvedValueOnce({ data: { id: 'session-2' } });
    await expect(client.compactSession({
      cwd: '/repo',
      sessionId: 'session-2',
      model: 'opencode/big-pickle',
    })).resolves.toBeUndefined();
    expect(createOpencodeMock).toHaveBeenCalledTimes(1);
  });

  it('Given acquire, snapshot, summarize, and poll consume time When compactSession runs Then they share one end-to-end deadline', async () => {
    const warmupSessionId = 'session-warmup';
    const blockingSessionId = 'session-blocking';
    const targetSessionId = 'session-target';
    const stageDelayMs = 45 * 1000;
    const messageCallCounts = new Map<string, number>();
    let pollSignal: AbortSignal | undefined;
    const messages = vi.fn().mockImplementation((
      { sessionID }: { sessionID: string },
      requestOptions: SummarizeRequestOptions,
    ) => {
      const messageCallCount = messageCallCounts.get(sessionID) ?? 0;
      messageCallCounts.set(sessionID, messageCallCount + 1);

      if (sessionID === targetSessionId && messageCallCount === 0) {
        return new Promise((resolve) => {
          setTimeout(() => resolve({ data: [] }), stageDelayMs);
        });
      }

      if (sessionID === targetSessionId) {
        pollSignal = requestOptions.signal;
        return new Promise<never>((_resolve, reject) => {
          requestOptions.signal?.addEventListener('abort', () => {
            reject(new Error('SDK poll aborted'));
          });
        });
      }

      return Promise.resolve({
        data: messageCallCount === 0 ? [] : [{
          info: {
            id: `summary-${sessionID}`,
            role: 'assistant',
            summary: true,
            time: { completed: 1 },
          },
        }],
      });
    });
    const summarize = vi.fn().mockImplementation(({ sessionID }: { sessionID: string }) => (
      sessionID === blockingSessionId || sessionID === targetSessionId
        ? new Promise((resolve) => {
          setTimeout(() => resolve({ data: { id: sessionID } }), stageDelayMs);
        })
        : Promise.resolve({ data: { id: sessionID } })
    ));
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn() },
        session: {
          create: vi.fn(),
          promptAsync: vi.fn(),
          summarize,
          messages,
        },
        event: { subscribe: vi.fn() },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });
    const client = new OpenCodeClient();

    await client.compactSession({
      cwd: '/repo',
      sessionId: warmupSessionId,
      model: 'opencode/big-pickle',
    });

    vi.useFakeTimers();
    const blockingCompactPromise = client.compactSession({
      cwd: '/repo',
      sessionId: blockingSessionId,
      model: 'opencode/big-pickle',
    });
    for (let i = 0; i < 20; i++) {
      await Promise.resolve();
    }
    expect(summarize).toHaveBeenCalledWith(expect.objectContaining({ sessionID: blockingSessionId }), expect.anything());

    const compactPromise = client.compactSession({
      cwd: '/repo',
      sessionId: targetSessionId,
      model: 'opencode/big-pickle',
    });

    await vi.advanceTimersByTimeAsync(stageDelayMs);
    await expect(blockingCompactPromise).resolves.toBeUndefined();
    expect(messages).toHaveBeenCalledWith(expect.objectContaining({ sessionID: targetSessionId }), expect.anything());

    await vi.advanceTimersByTimeAsync(stageDelayMs);
    expect(summarize).toHaveBeenCalledWith(expect.objectContaining({ sessionID: targetSessionId }), expect.anything());

    await vi.advanceTimersByTimeAsync(stageDelayMs);
    expect(messageCallCounts.get(targetSessionId)).toBe(2);
    expect(pollSignal?.aborted).toBe(false);

    const compactRejection = expect(compactPromise).rejects.toThrow('OpenCode session summarize timed out');
    await vi.advanceTimersByTimeAsync(stageDelayMs);

    expect(pollSignal?.aborted).toBe(true);
    await compactRejection;
  });

  it('Given a summary still generating When compactSession runs Then it waits until the summary completes', async () => {
    const summarize = vi.fn().mockResolvedValue({ data: { id: 'session-1' } });
    // The first time, we're going to have to do the same thing.
    // This message is not finished yet.
    // If you don't wait, OpenCode will refuse the following tool calls.
    const messages = vi.fn()
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({ data: [{ info: { id: 'sum-1', role: 'assistant', summary: true, time: {} } }] })
      .mockResolvedValueOnce({ data: [{ info: { id: 'sum-1', role: 'assistant', summary: true, time: { completed: 1 } } }] });
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn() },
        session: {
          create: vi.fn(),
          promptAsync: vi.fn(),
          summarize,
          messages,
        },
        event: { subscribe: vi.fn() },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });

    const { compactOpenCodeSession } = await import('../infra/opencode/client.js');
    await compactOpenCodeSession({
      cwd: '/tmp/project',
      sessionId: 'session-1',
      model: 'opencode/big-pickle',
    });

    expect(messages).toHaveBeenCalledTimes(3);
  });

  it('Given a summary message that completed with an error When compactSession runs Then it fails instead of treating the summary as successful', async () => {
    const summarize = vi.fn().mockResolvedValue({ data: { id: 'session-1' } });
    // OpenCode will also add time. scripted to the error finish summary.
    // We're not going to make a mistake. We're going to make a mistake.
    // We're going to have to do it again for the same reason.
    //
    // I'm going to show you how to do that.
    // I'm going to use the same response to snapsshot, and I'm going to make it clear that it's super.
    // And I'm going to show you how to do that.
    // We're going to have to run a test to see if we can find a path that's missing.
    // I can't reproduce the case I want to "this sumry itself fails with an error."
    const messages = vi.fn()
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({
        data: [{
          info: {
            id: 'sum-new',
            role: 'assistant',
            summary: true,
            time: { completed: 1 },
            error: { message: 'context length exceeded' },
          },
        }],
      });
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn() },
        session: {
          create: vi.fn(),
          promptAsync: vi.fn(),
          summarize,
          messages,
        },
        event: { subscribe: vi.fn() },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });

    const { compactOpenCodeSession } = await import('../infra/opencode/client.js');
    await expect(compactOpenCodeSession({
      cwd: '/tmp/project',
      sessionId: 'session-1',
      model: 'opencode/big-pickle',
    })).rejects.toThrow('context length exceeded');

    expect(messages).toHaveBeenCalledTimes(2);
  });

  it('Given a past failed summary message excluded from this call by id and this call\'s own summary succeeding at the first poll When compactSession runs Then it completes without throwing (the stale failure is not mistaken for the current one)', async () => {
    // So we're going to return the full history of the codex.com.
    // We're going to have to make sure that we're not doing anything about it.
    // summary 1 I found an exception.sessionId  phase Hey resume
    // Because it's reusable, previous failures messages will continue in history.
    // We need to narrow down the target to the sumary created by this summarize.
    //
    // So let's take a look at this.
    // We're going to have to find the message that's not a string.
    // We're going to have to use the id to get rid of the id.
    // I can no longer reproduce the two things I can't distinguish. Instead, I can't.
    // I'm going to give you an example of how to do this.
    // I'm going to show you how to do this.
    // I'm going to make sure that this is the first time that you've made a success of your past.
    // You can verify the intentions of the old test, "Don't hide it," along with the real contract.
    const staleFailedSummary = {
      info: {
        id: 'sum-old-failed',
        role: 'assistant' as const,
        summary: true,
        time: { completed: 1 },
        error: { message: 'context length exceeded (stale failure from an earlier phase)' },
      },
    };
    const summarize = vi.fn().mockResolvedValue({ data: { id: 'session-1' } });
    const messages = vi.fn()
      // Before the first snapsshot and summarize: only sumory that failed in the past exists.
      .mockResolvedValueOnce({ data: [staleFailedSummary] })
      // The second time: this minute has already appeared and finished without error.
      .mockResolvedValueOnce({
        data: [
          staleFailedSummary,
          {
            info: {
              id: 'sum-new-success',
              role: 'assistant',
              summary: true,
              time: { completed: 2 },
            },
          },
        ],
      });
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn() },
        session: {
          create: vi.fn(),
          promptAsync: vi.fn(),
          summarize,
          messages,
        },
        event: { subscribe: vi.fn() },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });

    const { compactOpenCodeSession } = await import('../infra/opencode/client.js');
    await expect(compactOpenCodeSession({
      cwd: '/tmp/project',
      sessionId: 'session-1',
      model: 'opencode/big-pickle',
    })).resolves.toBeUndefined();

    expect(messages).toHaveBeenCalledTimes(2);
  });

  it('Given a past summary message stuck without a completed time excluded from this call by id When compactSession runs Then it completes on this call\'s own summary without waiting on the stale pending message', async () => {
    // We're going to have to do something about this.
    // I'm going to show you how to do that.
    // Even if you're here, you don't have to wait any longer if you're finished.
    //
    // We're going to use the "id" function to make sure that we don't fail.
    // I'm going to make a distinction between the old ones and the old ones.
    // I'm going to make sure that this minute appears when I'm done with pll plasmmarize.
    // stale Contact Us existingSummaryIds Sign up poll Side Search
    // Subject!existingSummaryIds.has)Number of calls to be excluded from
    // I'll check it two times without waiting.
    const stalePendingSummary = {
      info: {
        id: 'sum-old-pending',
        role: 'assistant' as const,
        summary: true,
        time: {},
      },
    };
    const summarize = vi.fn().mockResolvedValue({ data: { id: 'session-1' } });
    const messages = vi.fn()
      // It's the first time we've been working on it, we've been working on it.
      .mockResolvedValueOnce({ data: [stalePendingSummary] })
      // The second time I've done it, I've done it.
      .mockResolvedValueOnce({
        data: [
          stalePendingSummary,
          {
            info: {
              id: 'sum-new-success',
              role: 'assistant',
              summary: true,
              time: { completed: 2 },
            },
          },
        ],
      });
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn() },
        session: {
          create: vi.fn(),
          promptAsync: vi.fn(),
          summarize,
          messages,
        },
        event: { subscribe: vi.fn() },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });

    const { compactOpenCodeSession } = await import('../infra/opencode/client.js');
    await expect(compactOpenCodeSession({
      cwd: '/tmp/project',
      sessionId: 'session-1',
      model: 'opencode/big-pickle',
    })).resolves.toBeUndefined();

    expect(messages).toHaveBeenCalledTimes(2);
  });

  it('Given a summary message with no id in the pre-summarize snapshot When compactSession runs Then it fails fast instead of silently accepting the message', async () => {
    // AssistantMessage.id is a SDK contract
    // The required field in gen/ types. gen.d.ts). without id.
    // So let's go back to the previous segment.
    // Leave the place to be different.collectExistingSummaryIds()(summarize Previous
    // Snapshot (reads snapshot) doesn't overlook this, but will fail on the spot.
    // Because it falls at the point of snapsshot, summarize is never called.
    const summarize = vi.fn().mockResolvedValue({ data: { id: 'session-1' } });
    const messages = vi.fn().mockResolvedValue({
      data: [{
        info: {
          // I'm going to make sure you don't miss it.
          role: 'assistant',
          summary: true,
          time: { completed: 1 },
        },
      }],
    });
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn() },
        session: {
          create: vi.fn(),
          promptAsync: vi.fn(),
          summarize,
          messages,
        },
        event: { subscribe: vi.fn() },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });

    const { compactOpenCodeSession } = await import('../infra/opencode/client.js');
    await expect(compactOpenCodeSession({
      cwd: '/tmp/project',
      sessionId: 'session-1',
      model: 'opencode/big-pickle',
    })).rejects.toThrow('OpenCode summary message has no id: session-1');

    expect(summarize).not.toHaveBeenCalled();
  });

  it('Given a summary message with no id appearing while polling for completion When compactSession runs Then it fails fast instead of silently accepting the message', async () => {
    // So let's go back to our example.
    // waitForSummaryToComplete()(summarize Verify the later polling) side.
    // Snapshot passed empty without sumary, unided at the first pit
    // Returns sumary. summarize () itself should already be called.
    const summarize = vi.fn().mockResolvedValue({ data: { id: 'session-1' } });
    const messages = vi.fn()
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({
        data: [{
          info: {
            // I'm going to make sure you don't miss it.
            role: 'assistant',
            summary: true,
            time: { completed: 1 },
          },
        }],
      });
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn() },
        session: {
          create: vi.fn(),
          promptAsync: vi.fn(),
          summarize,
          messages,
        },
        event: { subscribe: vi.fn() },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });

    const { compactOpenCodeSession } = await import('../infra/opencode/client.js');
    await expect(compactOpenCodeSession({
      cwd: '/tmp/project',
      sessionId: 'session-1',
      model: 'opencode/big-pickle',
    })).rejects.toThrow('OpenCode summary message has no id: session-1');

    expect(summarize).toHaveBeenCalledTimes(1);
    expect(messages).toHaveBeenCalledTimes(2);
  });

  it('Given session.messages returns no data before summarize When compactSession runs Then it fails instead of assuming there are no existing summaries', async () => {
    const summarize = vi.fn().mockResolvedValue({ data: { id: 'session-1' } });
    // collectExistingSummaryIds()(summarize Previous snapshot) data Not read
    // So we're going to have to go ahead and remove the previous one.
    // This call can occur before summarize.
    // summarize fails without ever being called.
    const messages = vi.fn().mockResolvedValue({});
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn() },
        session: {
          create: vi.fn(),
          promptAsync: vi.fn(),
          summarize,
          messages,
        },
        event: { subscribe: vi.fn() },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });

    const { compactOpenCodeSession } = await import('../infra/opencode/client.js');
    await expect(compactOpenCodeSession({
      cwd: '/tmp/project',
      sessionId: 'session-1',
      model: 'opencode/big-pickle',
    })).rejects.toThrow('not readable before summarize');

    expect(summarize).not.toHaveBeenCalled();
  });

  it('Given session.messages returns no data while waiting for summary When compactSession runs Then it fails instead of assuming the summary finished', async () => {
    const summarize = vi.fn().mockResolvedValue({ data: { id: 'session-1' } });
    // I'm going to show you how to do that.
    // (Laughter)
    // We're going to have to make sure that we're not going to be able to make a decision.
    // It is necessary to stop.
    const messages = vi.fn()
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({});
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn() },
        session: {
          create: vi.fn(),
          promptAsync: vi.fn(),
          summarize,
          messages,
        },
        event: { subscribe: vi.fn() },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });

    const { compactOpenCodeSession } = await import('../infra/opencode/client.js');
    await expect(compactOpenCodeSession({
      cwd: '/tmp/project',
      sessionId: 'session-1',
      model: 'opencode/big-pickle',
    })).rejects.toThrow('not readable while waiting for summary');

    expect(summarize).toHaveBeenCalledTimes(1);
  });

  it('Given a past failed summary message not yet superseded by this call\'s summary at the first poll When compactSession runs Then it completes without mistaking the stale failure for the current summary', async () => {
    // So let's look at this.
    // There's a time difference before the completion occurs in the history.
    // We're going to do the same thing.
    // We're not going to be able to do that.
    // They’re going to make an exception.sessionId  phase Hey resume And that’s what we’re going to do
    // This scenario can be practical.
    const staleFailedSummary = {
      info: {
        id: 'sum-old',
        role: 'assistant' as const,
        summary: true,
        error: { message: 'stale failure from an earlier compaction' },
        time: { completed: 1 },
      },
    };
    const summarize = vi.fn().mockResolvedValue({ data: { id: 'session-1' } });
    const messages = vi.fn()
      // Before the first snapsshot and summarize: only sumory that failed in the past exists.
      .mockResolvedValueOnce({ data: [staleFailedSummary] })
      // The first time I've seen it, I've seen it.
      .mockResolvedValueOnce({ data: [staleFailedSummary] })
      // Third time: This minute appears in the history. It's finished without error.
      .mockResolvedValueOnce({
        data: [
          staleFailedSummary,
          {
            info: {
              id: 'sum-new',
              role: 'assistant',
              summary: true,
              time: { completed: 2 },
            },
          },
        ],
      });
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn() },
        session: {
          create: vi.fn(),
          promptAsync: vi.fn(),
          summarize,
          messages,
        },
        event: { subscribe: vi.fn() },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });

    const { compactOpenCodeSession } = await import('../infra/opencode/client.js');
    await expect(compactOpenCodeSession({
      cwd: '/tmp/project',
      sessionId: 'session-1',
      model: 'opencode/big-pickle',
    })).resolves.toBeUndefined();

    expect(messages).toHaveBeenCalledTimes(3);
  });

  it('Given a past successful summary not yet superseded by this call\'s summary at the first poll When compactSession runs Then it waits for this call\'s own summary instead of returning on the stale success', async () => {
    // I'm going to show you how to do that.
    // I'm going to return immediately and remain in the context before the compression and proceed to the next prompt.
    const staleSucceededSummary = {
      info: {
        id: 'sum-old',
        role: 'assistant' as const,
        summary: true,
        time: { completed: 1 },
      },
    };
    const summarize = vi.fn().mockResolvedValue({ data: { id: 'session-1' } });
    const messages = vi.fn()
      // It's the only successful sumary that exists in the past.
      .mockResolvedValueOnce({ data: [staleSucceededSummary] })
      // The first time I've seen it, I've seen it.
      .mockResolvedValueOnce({ data: [staleSucceededSummary] })
      // Third time: This portion has appeared, but it's not finished yet. Don't return it here.
      .mockResolvedValueOnce({
        data: [
          staleSucceededSummary,
          { info: { id: 'sum-new', role: 'assistant', summary: true, time: {} } },
        ],
      })
      // Fourth time: This is done.
      .mockResolvedValueOnce({
        data: [
          staleSucceededSummary,
          { info: { id: 'sum-new', role: 'assistant', summary: true, time: { completed: 2 } } },
        ],
      });
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn() },
        session: {
          create: vi.fn(),
          promptAsync: vi.fn(),
          summarize,
          messages,
        },
        event: { subscribe: vi.fn() },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });

    const { compactOpenCodeSession } = await import('../infra/opencode/client.js');
    await expect(compactOpenCodeSession({
      cwd: '/tmp/project',
      sessionId: 'session-1',
      model: 'opencode/big-pickle',
    })).resolves.toBeUndefined();

    // We're not going to return the return value.
    // Call in the number of times that you have continued your polling.
    expect(messages).toHaveBeenCalledTimes(4);
  });

  it('Given this call\'s summary never appears in history When compactSession runs Then it rejects after the wait timeout instead of assuming the summary was unnecessary', async () => {
    // Local false providers:
    // If I call session.summarize (), the return value is true.
    // There was a single message in there.
    // So, "this sumary doesn't appear at all in the history."
    // It's abnormal. It's been there before.
    // We're not going to have to do that.
    // The branch was removed because it was based on wrong assumptions.
    // Now we're going to go to OPEENCODE_SUMMARY_WAIT_TIMI_MS = 3 minutes.
    // I'll wait for you. If you don't show up.
    // It's a good idea. It's a great idea.
    const summarize = vi.fn().mockResolvedValue({ data: { id: 'session-1' } });
    const messages = vi.fn().mockResolvedValue({ data: [] });
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn() },
        session: {
          create: vi.fn(),
          promptAsync: vi.fn(),
          summarize,
          messages,
        },
        event: { subscribe: vi.fn() },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });

    vi.useFakeTimers();
    const { compactOpenCodeSession } = await import('../infra/opencode/client.js');
    const compactPromise = compactOpenCodeSession({
      cwd: '/tmp/project',
      sessionId: 'session-1',
      model: 'opencode/big-pickle',
    });

    // &gt;&gt;Chris Yerga:
    // I'm going to write it like this, and I'm going to write it like this.
    // We're going to have to make sure that we don't have to worry about it.
    // Time to go beyond.
    let settled = false;
    compactPromise.then(() => { settled = true; }, () => { settled = true; });
    const compactRejection = expect(compactPromise).rejects.toThrow('OpenCode session summarize timed out');

    // OPENCODE_SUMMARY_POLL_INTERVAL_MS = 500 ms)
    // By the time you've advanced one minute, you shouldn't be sure yet.
    await vi.advanceTimersByTimeAsync(500);
    expect(settled).toBe(false);
    const callsAfterFirstPoll = messages.mock.calls.length;
    // snapshot(collectExistingSummaryIds)Parts 1 Time + First time poll Parts 1 Do it again
    // Minimum 2 The time is called.
    expect(callsAfterFirstPoll).toBeGreaterThan(1);

    // I'm going to show you how to do this.
    // It is until it is over.
    await vi.advanceTimersByTimeAsync(3 * 60 * 1000);

    expect(settled).toBe(true);
    // I'll also make sure that the padding has actually been repeated.
    expect(messages.mock.calls.length).toBeGreaterThan(callsAfterFirstPoll);
    await compactRejection;
  });
});
