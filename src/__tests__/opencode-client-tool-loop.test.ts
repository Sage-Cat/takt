vi.mock('../infra/managed-providers/loader.js', () => import('./helpers/managed-sdk.js'));
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createOpenCodeServerStartMock } from './helpers/opencode-server-process-test-helpers.js';
import {
  MockEventStream,
  textPartUpdated,
  reasoningPartUpdated,
  sensitiveToolPartUpdated,
  expectStreamTextOnce,
  expectStreamThinkingOnce,
  sessionIdle,
  successfulSessionAbort,
  unavailableToolErrorEvent,
  promptTextOfCall,
  startTimerPump,
} from './helpers/opencode-client-test-helpers.js';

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
      listen: vi.fn((_port: number, _host: string, cb: () => void) => {
        cb();
      }),
      address: vi.fn(() => ({ port: 62000 })),
      close: vi.fn((cb?: (err?: Error) => void) => cb?.()),
    };
  },
}));

vi.mock('../infra/opencode/server-process.js', () => ({
  startOpenCodeServer: createOpenCodeServerStartMock(createOpencodeMock),
}));

describe('OpenCodeClient tool loop recovery', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    const { resetSharedServer } = await import('../infra/opencode/client.js');
    resetSharedServer();
  });

  // So let's go back to our browser and see what we can do.
  // The assertion will be forced to zero on fake timers.
  let pump: { stop: () => Promise<void> };

  beforeEach(() => {
    pump = startTimerPump(20);
  });

  afterEach(async () => {
    await pump.stop();
  });

  it('should return provider error when the same unavailable OpenCode tool error repeats', async () => {
    const { OpenCodeClient } = await import('../infra/opencode/client.js');
    const unavailableToolError = "Model tried to call unavailable tool 'invalid'. Available tools: glob, grep, read.";
    const stream = new MockEventStream([
      {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'tool-part-1',
            type: 'tool',
            callID: 'call-run-1',
            tool: 'run',
            state: { status: 'error', input: { command: 'echo report' }, error: unavailableToolError },
          },
        },
      },
      {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'tool-part-2',
            type: 'tool',
            callID: 'call-run-2',
            tool: 'run',
            state: { status: 'error', input: { command: 'echo report' }, error: unavailableToolError },
          },
        },
      },
      {
        type: 'session.idle',
        properties: { sessionID: 'session-tool-loop' },
      },
    ], 'session-tool-loop');

    // We're going to print out the same output for each session.
    // Recurrence, and turn the third time into telminal.
    const correctionStream = new MockEventStream([
      {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'tool-part-3',
            type: 'tool',
            callID: 'call-run-3',
            tool: 'run',
            state: { status: 'error', input: { command: 'echo report' }, error: unavailableToolError },
          },
        },
      },
      {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'tool-part-4',
            type: 'tool',
            callID: 'call-run-4',
            tool: 'run',
            state: { status: 'error', input: { command: 'echo report' }, error: unavailableToolError },
          },
        },
      },
    ], 'session-tool-loop');
    const freshStream = new MockEventStream([
      {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'tool-part-5',
            type: 'tool',
            callID: 'call-run-5',
            tool: 'run',
            state: { status: 'error', input: { command: 'echo report' }, error: unavailableToolError },
          },
        },
      },
      {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'tool-part-6',
            type: 'tool',
            callID: 'call-run-6',
            tool: 'run',
            state: { status: 'error', input: { command: 'echo report' }, error: unavailableToolError },
          },
        },
      },
    ], 'session-tool-fresh');
    const promptAsync = vi.fn().mockResolvedValue(undefined);
    const sessionCreate = vi.fn()
      .mockResolvedValueOnce({ data: { id: 'session-tool-loop' } })
      .mockResolvedValueOnce({ data: { id: 'session-tool-fresh' } });
    const subscribe = vi.fn()
      .mockResolvedValueOnce({ stream })
      .mockResolvedValueOnce({ stream: correctionStream })
      .mockResolvedValueOnce({ stream: freshStream });
    const abort = successfulSessionAbort();

    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn().mockResolvedValue({ data: {} }) },
        session: { create: sessionCreate, promptAsync, abort },
        event: { subscribe },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });

    const client = new OpenCodeClient();
    const userInstruction = 'write report';
    const result = await client.call('coder', userInstruction, {
      cwd: '/tmp',
      model: 'opencode/qwen3-coder-next',
    });

    expect(result.status).toBe('error');
    expect(result.content).toContain('run');
    expect(result.content).toContain(unavailableToolError);
    expect(promptAsync).toHaveBeenCalledTimes(3);
    expect(sessionCreate).toHaveBeenCalledTimes(2);
    expect(promptTextOfCall(promptAsync, 1)).not.toContain(userInstruction);
    expect(promptTextOfCall(promptAsync, 2)).toContain(userInstruction);
    expect(abort).toHaveBeenCalledTimes(3);
    if (promptAsync.mock.invocationCallOrder[1] === undefined || promptAsync.mock.invocationCallOrder[2] === undefined) {
      throw new Error('Expected correction and fresh-session prompt calls');
    }
    expect(abort.mock.invocationCallOrder[0]).toBeLessThan(promptAsync.mock.invocationCallOrder[1]);
    expect(abort.mock.invocationCallOrder[1]).toBeLessThan(promptAsync.mock.invocationCallOrder[2]);
    expect(promptAsync.mock.calls.map(([payload]) => (payload as { sessionID: string }).sessionID)).toEqual([
      'session-tool-loop',
      'session-tool-loop',
      'session-tool-fresh',
    ]);
    expect(stream.returnSpy).toHaveBeenCalled();
    expect(correctionStream.returnSpy).toHaveBeenCalled();
    expect(freshStream.returnSpy).toHaveBeenCalled();
  });

  // The actual regression of v3-r4: keep calling 'list' which does not exist in opencode 1.17.18
  // Even after the release session, the same name was re-examined.
  // And then we can add a list of valid tools to the preposition.
  // Right after saying "list" doesn't exist, he was redirecting it as available.
  // The first statement is the same as the previous one.
  // Remove (internal pseudo-synchronous tool)
  // fixing inducting.

  it('should not re-advertise the phantom list tool in the recovery preamble (v3-r4 regression)', async () => {
    const { OpenCodeClient } = await import('../infra/opencode/client.js');
    const listUnavailableError = "Model tried to call unavailable tool 'list'. Available tools: bash, edit, glob, grep, invalid, read, skill, todowrite, webfetch, write.";
    const listErrorPart = (index: number) => ({
      type: 'message.part.updated',
      properties: {
        part: {
          id: `list-part-${index}`,
          type: 'tool',
          callID: `call-list-${index}`,
          tool: 'list',
          state: { status: 'error', input: { path: '.' }, error: listUnavailableError },
        },
      },
    });
    const stream = new MockEventStream([listErrorPart(1), listErrorPart(2)], 'session-list-loop');
    const correctionStream = new MockEventStream([listErrorPart(3), listErrorPart(4)], 'session-list-loop');
    const freshStream = new MockEventStream([listErrorPart(5), listErrorPart(6)], 'session-list-loop-fresh');
    const promptAsync = vi.fn().mockResolvedValue(undefined);
    const sessionCreate = vi.fn()
      .mockResolvedValueOnce({ data: { id: 'session-list-loop' } })
      .mockResolvedValueOnce({ data: { id: 'session-list-loop-fresh' } });
    const abort = successfulSessionAbort();
    const subscribe = vi.fn()
      .mockResolvedValueOnce({ stream })
      .mockResolvedValueOnce({ stream: correctionStream })
      .mockResolvedValueOnce({ stream: freshStream });

    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn().mockResolvedValue({ data: {} }) },
        session: { create: sessionCreate, promptAsync, abort },
        event: { subscribe },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });

    const client = new OpenCodeClient();
    const userInstruction = 'fix the findings';
    const result = await client.call('coder', userInstruction, {
      cwd: '/tmp',
      model: 'opencode/qwen3-coder-next',
    });

    // The same name resuscitation after rebuking ends with a real failure v3-r4.
    expect(result.status).toBe('error');
    expect(result.content).toContain("'list'");
    expect(promptAsync).toHaveBeenCalledTimes(3);
    expect(sessionCreate).toHaveBeenCalledTimes(2);
    expect(abort).toHaveBeenCalledTimes(3);
    expect(promptAsync.mock.calls.map(([payload]) => (payload as { sessionID: string }).sessionID)).toEqual([
      'session-list-loop',
      'session-list-loop',
      'session-list-loop-fresh',
    ]);

    const correctionPrompt = promptTextOfCall(promptAsync, 1);
    expect(correctionPrompt).toContain('list');
    expect(correctionPrompt).not.toContain(userInstruction);
    const freshPrompt = promptTextOfCall(promptAsync, 2);
    expect(freshPrompt).toContain(userInstruction);
  });

  // OpenCode denied tool calls `invalid` Fake tool status='completed'
  // I'm going to give you an example of how to do this.
  // Three detectors didn't fire at all. I'll test them in real form.
  const invalidToolPart = (index: number, attempted: string, error: string) => ({
    type: 'message.part.updated',
    properties: {
      part: {
        id: `invalid-part-${index}`,
        type: 'tool',
        callID: `call-invalid-${index}`,
        tool: 'invalid',
        state: {
          status: 'completed',
          input: { tool: attempted, error },
          output: `The arguments provided to the tool are invalid: ${error}`,
          title: 'invalid',
        },
      },
    },
  });

  const runInvalidScenario = async (events: unknown[]) => {
    const { OpenCodeClient } = await import('../infra/opencode/client.js');
    const sessionCreate = vi.fn()
      .mockResolvedValueOnce({ data: { id: 'session-invalid-loop' } })
      .mockResolvedValue({ data: { id: 'session-invalid-loop-fresh' } });
    let subscription = 0;
    const subscribe = vi.fn().mockImplementation(() => {
      subscription += 1;
      const sessionID = sessionCreate.mock.calls.length > 1
        ? 'session-invalid-loop-fresh'
        : 'session-invalid-loop';
      const attemptEvents = events.map((event) => {
        const value = event as { type: string; properties: { part: Record<string, unknown> } };
        return {
          ...value,
          properties: {
            ...value.properties,
            part: {
              ...value.properties.part,
              id: `${String(value.properties.part.id)}-${subscription}`,
              callID: `${String(value.properties.part.callID)}-${subscription}`,
            },
          },
        };
      });
      return Promise.resolve({
        stream: new MockEventStream([
          ...attemptEvents,
          sessionIdle(sessionID),
        ], sessionID),
      });
    });
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn().mockResolvedValue({ data: {} }) },
        session: {
          create: sessionCreate,
          promptAsync: vi.fn().mockResolvedValue(undefined),
          abort: successfulSessionAbort(),
        },
        event: { subscribe },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });
    const client = new OpenCodeClient();
    return client.call('coder', 'write report', { cwd: '/tmp', model: 'opencode/qwen3-coder-next' });
  };

  it('should treat a completed "invalid" tool part as a rejected tool call and stop the repeating loop', async () => {
    const error = "Model tried to call unavailable tool 'list'. Available tools: bash, edit, glob, grep, read.";
    const result = await runInvalidScenario([
      invalidToolPart(1, 'list', error),
      invalidToolPart(2, 'list', error),
      invalidToolPart(3, 'list', error),
      invalidToolPart(4, 'list', error),
    ]);

    expect(result.status).toBe('error');
    // "list" instead of "invalid" with the original tool name we wanted to call on the detector.
    expect(result.content).toContain('list');
  });

  it('should treat a completed "invalid" tool part reporting a missing argument as a rejected call', async () => {
    const error = "Required argument 'filePath' is missing or invalid.";
    const result = await runInvalidScenario([
      invalidToolPart(1, 'read', error),
      invalidToolPart(2, 'read', error),
      invalidToolPart(3, 'read', error),
      invalidToolPart(4, 'read', error),
    ]);

    expect(result.status).toBe('error');
    expect(result.content).toContain('read');
  });

  it('should not punish a single invalid tool call that the model corrects on its own', async () => {
    const error = "Model tried to call unavailable tool 'list'. Available tools: bash, edit, glob, grep, read.";
    const result = await runInvalidScenario([
      invalidToolPart(1, 'list', error),
      {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'tool-part-ok',
            type: 'tool',
            callID: 'call-ok',
            sessionID: 'session-invalid-loop',
            tool: 'read',
            state: { status: 'completed', input: { filePath: '/tmp/a.ts' }, output: 'ok', title: 'read' },
          },
        },
      },
    ]);

    // A single gesture allows for self-reformation.
    // I switched to bash / glob.)
    expect(result.status).toBe('done');
  });

  it('should return provider error when the same invalid OpenCode tool error repeats', async () => {
    const { OpenCodeClient } = await import('../infra/opencode/client.js');
    const invalidToolError = "Model tried to call invalid tool 'run'. Available tools: glob, grep, read.";
    const stream = new MockEventStream([
      {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'tool-part-1',
            type: 'tool',
            callID: 'call-run-1',
            tool: 'run',
            state: { status: 'error', input: { command: 'echo report' }, error: invalidToolError },
          },
        },
      },
      {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'tool-part-2',
            type: 'tool',
            callID: 'call-run-2',
            tool: 'run',
            state: { status: 'error', input: { command: 'echo report' }, error: invalidToolError },
          },
        },
      },
      {
        type: 'session.idle',
        properties: { sessionID: 'session-invalid-tool-loop' },
      },
    ], 'session-invalid-tool-loop');

    // Resurrected the same print in both connection and flex session.
    const correctionStream = new MockEventStream([
      {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'tool-part-3',
            type: 'tool',
            callID: 'call-run-3',
            tool: 'run',
            state: { status: 'error', input: { command: 'echo report' }, error: invalidToolError },
          },
        },
      },
      {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'tool-part-4',
            type: 'tool',
            callID: 'call-run-4',
            tool: 'run',
            state: { status: 'error', input: { command: 'echo report' }, error: invalidToolError },
          },
        },
      },
    ], 'session-invalid-tool-loop');
    const freshStream = new MockEventStream([
      unavailableToolErrorEvent('tool-part-5', 'call-run-5', 'run', 'glob, grep, read', invalidToolError),
      unavailableToolErrorEvent('tool-part-6', 'call-run-6', 'run', 'glob, grep, read', invalidToolError),
    ], 'session-invalid-tool-loop-fresh');
    const promptAsync = vi.fn().mockResolvedValue(undefined);
    const sessionCreate = vi.fn()
      .mockResolvedValueOnce({ data: { id: 'session-invalid-tool-loop' } })
      .mockResolvedValueOnce({ data: { id: 'session-invalid-tool-loop-fresh' } });
    const subscribe = vi.fn()
      .mockResolvedValueOnce({ stream })
      .mockResolvedValueOnce({ stream: correctionStream })
      .mockResolvedValueOnce({ stream: freshStream });

    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn().mockResolvedValue({ data: {} }) },
        session: { create: sessionCreate, promptAsync, abort: successfulSessionAbort() },
        event: { subscribe },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });

    const client = new OpenCodeClient();
    const userInstruction = 'write report';
    const result = await client.call('coder', userInstruction, {
      cwd: '/tmp',
      model: 'opencode/qwen3-coder-next',
    });

    expect(result.status).toBe('error');
    expect(result.content).toContain('run');
    expect(result.content).toContain(invalidToolError);
    expect(promptAsync).toHaveBeenCalledTimes(3);
    expect(sessionCreate).toHaveBeenCalledTimes(2);
    expect(promptTextOfCall(promptAsync, 1)).not.toContain(userInstruction);
    expect(promptTextOfCall(promptAsync, 2)).toContain(userInstruction);
    expect(stream.returnSpy).toHaveBeenCalled();
  });

  it('should return provider error when unavailable OpenCode tool errors alternate tools', async () => {
    const { OpenCodeClient } = await import('../infra/opencode/client.js');
    const runToolError = "Model tried to call unavailable tool 'run'. Available tools: glob, grep, read.";
    const listToolError = "Model tried to call invalid tool 'list'. Available tools: glob, grep, read.";
    const stream = new MockEventStream([
      {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'tool-part-1',
            type: 'tool',
            callID: 'call-run-1',
            tool: 'run',
            state: { status: 'error', input: { command: 'echo report' }, error: runToolError },
          },
        },
      },
      {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'tool-part-2',
            type: 'tool',
            callID: 'call-list-1',
            tool: 'list',
            state: { status: 'error', input: {}, error: listToolError },
          },
        },
      },
      {
        type: 'session.idle',
        properties: { sessionID: 'session-alternating-tool-loop' },
      },
    ], 'session-alternating-tool-loop');

    // Even connection and freesh session will start a cross loop and verify the terminal.
    const correctionStream = new MockEventStream([
      {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'tool-part-3',
            type: 'tool',
            callID: 'call-run-2',
            tool: 'run',
            state: { status: 'error', input: { command: 'echo report' }, error: runToolError },
          },
        },
      },
      {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'tool-part-4',
            type: 'tool',
            callID: 'call-list-2',
            tool: 'list',
            state: { status: 'error', input: {}, error: listToolError },
          },
        },
      },
    ], 'session-alternating-tool-loop');
    const freshStream = new MockEventStream([
      unavailableToolErrorEvent('tool-part-5', 'call-run-3', 'run', 'glob, grep, read', runToolError),
      unavailableToolErrorEvent('tool-part-6', 'call-list-3', 'list', 'glob, grep, read', listToolError),
    ], 'session-alternating-tool-loop-fresh');
    const promptAsync = vi.fn().mockResolvedValue(undefined);
    const sessionCreate = vi.fn()
      .mockResolvedValueOnce({ data: { id: 'session-alternating-tool-loop' } })
      .mockResolvedValueOnce({ data: { id: 'session-alternating-tool-loop-fresh' } });
    const subscribe = vi.fn()
      .mockResolvedValueOnce({ stream })
      .mockResolvedValueOnce({ stream: correctionStream })
      .mockResolvedValueOnce({ stream: freshStream });

    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn().mockResolvedValue({ data: {} }) },
        session: { create: sessionCreate, promptAsync, abort: successfulSessionAbort() },
        event: { subscribe },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });

    const client = new OpenCodeClient();
    const userInstruction = 'write report';
    const result = await client.call('coder', userInstruction, {
      cwd: '/tmp',
      model: 'opencode/qwen3-coder-next',
    });

    expect(result.status).toBe('error');
    expect(result.content).toContain('list');
    expect(result.content).toContain(listToolError);
    expect(promptAsync).toHaveBeenCalledTimes(3);
    expect(sessionCreate).toHaveBeenCalledTimes(2);
    expect(promptTextOfCall(promptAsync, 1)).not.toContain(userInstruction);
    expect(promptTextOfCall(promptAsync, 2)).toContain(userInstruction);
    expect(stream.returnSpy).toHaveBeenCalled();
  });

  it('should detect unavailable tool loop even when running state precedes each error', async () => {
    const { OpenCodeClient } = await import('../infra/opencode/client.js');
    const toolError = "Model tried to call unavailable tool 'invalid'. Available tools: glob, grep, read.";
    const stream = new MockEventStream([
      {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'tool-part-1',
            type: 'tool',
            callID: 'call-run-1',
            tool: 'run',
            state: { status: 'running', input: { command: 'echo report' }, title: 'run' },
          },
        },
      },
      {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'tool-part-1',
            type: 'tool',
            callID: 'call-run-1',
            tool: 'run',
            state: { status: 'error', input: { command: 'echo report' }, error: toolError },
          },
        },
      },
      {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'tool-part-2',
            type: 'tool',
            callID: 'call-run-2',
            tool: 'run',
            state: { status: 'running', input: { command: 'echo report' }, title: 'run' },
          },
        },
      },
      {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'tool-part-2',
            type: 'tool',
            callID: 'call-run-2',
            tool: 'run',
            state: { status: 'error', input: { command: 'echo report' }, error: toolError },
          },
        },
      },
      {
        type: 'session.idle',
        properties: { sessionID: 'session-running-then-error-loop' },
      },
    ], 'session-running-then-error-loop');

    // We're going to do the same loop on the retry side, and we're going to test the old cutting contracts
    const correctionStream = new MockEventStream([
      unavailableToolErrorEvent('tool-part-3', 'call-run-3', 'run'),
      unavailableToolErrorEvent('tool-part-4', 'call-run-4', 'run'),
    ], 'session-running-then-error-loop');
    const freshStream = new MockEventStream([
      unavailableToolErrorEvent('tool-part-5', 'call-run-5', 'run'),
      unavailableToolErrorEvent('tool-part-6', 'call-run-6', 'run'),
    ], 'session-running-then-error-loop-fresh');
    const promptAsync = vi.fn().mockResolvedValue(undefined);
    const sessionCreate = vi.fn()
      .mockResolvedValueOnce({ data: { id: 'session-running-then-error-loop' } })
      .mockResolvedValueOnce({ data: { id: 'session-running-then-error-loop-fresh' } });
    const subscribe = vi.fn()
      .mockResolvedValueOnce({ stream })
      .mockResolvedValueOnce({ stream: correctionStream })
      .mockResolvedValueOnce({ stream: freshStream });

    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn().mockResolvedValue({ data: {} }) },
        session: { create: sessionCreate, promptAsync, abort: successfulSessionAbort() },
        event: { subscribe },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });

    const client = new OpenCodeClient();
    const result = await client.call('coder', 'write report', {
      cwd: '/tmp',
      model: 'opencode/qwen3-coder-next',
    });

    expect(result.status).toBe('error');
    expect(result.content).toContain('run');
    expect(promptAsync).toHaveBeenCalledTimes(3);
    expect(sessionCreate).toHaveBeenCalledTimes(2);
    expect(stream.returnSpy).toHaveBeenCalled();
  });

  it('should ignore duplicate unavailable tool updates for the same OpenCode call', async () => {
    const { OpenCodeClient } = await import('../infra/opencode/client.js');
    const runToolError = "Model tried to call unavailable tool 'run'. Available tools: glob, grep, read.";
    const listToolError = "Model tried to call invalid tool 'list'. Available tools: glob, grep, read.";
    const stream = new MockEventStream([
      {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'tool-part-run',
            type: 'tool',
            callID: 'call-run-1',
            tool: 'run',
            state: { status: 'error', input: { command: 'echo report' }, error: runToolError },
          },
        },
      },
      {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'tool-part-run',
            type: 'tool',
            callID: 'call-run-1',
            tool: 'run',
            state: { status: 'error', input: { command: 'echo report' }, error: runToolError },
          },
        },
      },
      {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'tool-part-list',
            type: 'tool',
            callID: 'call-list-1',
            tool: 'list',
            state: { status: 'error', input: {}, error: listToolError },
          },
        },
      },
      {
        type: 'session.idle',
        properties: { sessionID: 'session-duplicate-tool-update' },
      },
    ], 'session-duplicate-tool-update');

    // We're going to go through the list and see how it works.
    const correctionStream = new MockEventStream([
      {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'tool-part-list-2',
            type: 'tool',
            callID: 'call-list-2',
            tool: 'list',
            state: { status: 'error', input: {}, error: listToolError },
          },
        },
      },
      {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'tool-part-list-3',
            type: 'tool',
            callID: 'call-list-3',
            tool: 'list',
            state: { status: 'error', input: {}, error: listToolError },
          },
        },
      },
    ], 'session-duplicate-tool-update');
    const freshStream = new MockEventStream([
      unavailableToolErrorEvent('tool-part-list-4', 'call-list-4', 'list', 'glob, grep, read', listToolError),
      unavailableToolErrorEvent('tool-part-list-5', 'call-list-5', 'list', 'glob, grep, read', listToolError),
    ], 'session-duplicate-tool-update-fresh');
    const promptAsync = vi.fn().mockResolvedValue(undefined);
    const sessionCreate = vi.fn()
      .mockResolvedValueOnce({ data: { id: 'session-duplicate-tool-update' } })
      .mockResolvedValueOnce({ data: { id: 'session-duplicate-tool-update-fresh' } });
    const subscribe = vi.fn()
      .mockResolvedValueOnce({ stream })
      .mockResolvedValueOnce({ stream: correctionStream })
      .mockResolvedValueOnce({ stream: freshStream });

    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn().mockResolvedValue({ data: {} }) },
        session: { create: sessionCreate, promptAsync, abort: successfulSessionAbort() },
        event: { subscribe },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });

    const client = new OpenCodeClient();
    const result = await client.call('coder', 'write report', {
      cwd: '/tmp',
      model: 'opencode/qwen3-coder-next',
    });

    expect(result.status).toBe('error');
    expect(result.content).toContain('list');
    expect(result.content).toContain(listToolError);
    expect(result.content).not.toContain(runToolError);
    // (The fire is not a duplicate run but the second list duplicate update is counted as one).
    // See with the tool names quoted by the prepositions.
    expect(promptTextOfCall(promptAsync, 1)).toContain('"list"');
    expect(stream.returnSpy).toHaveBeenCalled();
  });

  it('should continue when an unavailable OpenCode tool error occurs only once', async () => {
    const { OpenCodeClient } = await import('../infra/opencode/client.js');
    const unavailableToolError = "Model tried to call unavailable tool 'invalid'. Available tools: glob, grep, read.";
    const stream = new MockEventStream([
      {
        type: 'message.part.updated',
        properties: {
          part: {
            id: 'tool-part-1',
            type: 'tool',
            callID: 'call-run-1',
            tool: 'run',
            state: { status: 'error', input: { command: 'echo report' }, error: unavailableToolError },
          },
        },
      },
      {
        type: 'message.part.updated',
        properties: {
          part: { id: 'text-part-1', sessionID: 'session-single-tool-error', type: 'text', text: 'report ready' },
          delta: 'report ready',
        },
      },
      {
        type: 'session.idle',
        properties: { sessionID: 'session-single-tool-error' },
      },
    ], 'session-single-tool-error');

    const promptAsync = vi.fn().mockResolvedValue(undefined);
    const sessionCreate = vi.fn().mockResolvedValue({ data: { id: 'session-single-tool-error' } });
    const subscribe = vi.fn().mockResolvedValue({ stream });

    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn().mockResolvedValue({ data: {} }) },
        session: { create: sessionCreate, promptAsync, abort: successfulSessionAbort() },
        event: { subscribe },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });

    const client = new OpenCodeClient();
    const result = await client.call('coder', 'write report', {
      cwd: '/tmp',
      model: 'opencode/qwen3-coder-next',
    });

    expect(result.status).toBe('done');
    expect(result.content).toBe('report ready');
    expect(result.content).not.toContain(unavailableToolError);
  });

  it('should stream every text part and join all post-tool answer parts without earlier working text', async () => {
    const { OpenCodeClient } = await import('../infra/opencode/client.js');
    const sessionId = 'session-final-text';
    const stream = new MockEventStream([
      textPartUpdated(sessionId, 'note-part', 'Checked input.ts. Remaining: answer.'),
      sensitiveToolPartUpdated(sessionId, 'tool-part', 'unused-token'),
      textPartUpdated(sessionId, 'answer-part-1', 'final '),
      textPartUpdated(sessionId, 'answer-part-2', 'answer'),
      sessionIdle(sessionId),
    ], sessionId);
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn().mockResolvedValue({ data: {} }) },
        session: {
          create: vi.fn().mockResolvedValue({ data: { id: sessionId } }),
          promptAsync: vi.fn().mockResolvedValue(undefined),
          abort: successfulSessionAbort(),
        },
        event: { subscribe: vi.fn().mockResolvedValue({ stream }) },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });
    const onStream = vi.fn();

    const result = await new OpenCodeClient().call('coder', 'check input', {
      cwd: '/tmp',
      model: 'opencode/qwen3-coder-next',
      onStream,
    });

    expect(result.status).toBe('done');
    expect(result.content).toBe('final answer');
    expectStreamTextOnce(onStream, 'Checked input.ts. Remaining: answer.');
    expectStreamTextOnce(onStream, 'final ');
    expectStreamTextOnce(onStream, 'answer');
  });

  it('should return an empty successful result with the session when the turn ends with a tool, so a note before the tool is not the answer', async () => {
    const { OpenCodeClient } = await import('../infra/opencode/client.js');
    const sessionId = 'session-ends-with-tool';
    const stream = new MockEventStream([
      textPartUpdated(sessionId, 'note-part', 'Checked input.ts. Remaining: answer.'),
      sensitiveToolPartUpdated(sessionId, 'tool-part', 'unused-token'),
      sessionIdle(sessionId),
    ], sessionId);
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn().mockResolvedValue({ data: {} }) },
        session: {
          create: vi.fn().mockResolvedValue({ data: { id: sessionId } }),
          promptAsync: vi.fn().mockResolvedValue(undefined),
          abort: successfulSessionAbort(),
        },
        event: { subscribe: vi.fn().mockResolvedValue({ stream }) },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });
    const onStream = vi.fn();

    const result = await new OpenCodeClient().call('coder', 'check input', {
      cwd: '/tmp',
      model: 'opencode/qwen3-coder-next',
      onStream,
    });

    expect(result.status).toBe('done');
    expect(result.content).toBe('');
    expect(result.sessionId).toBe(sessionId);
    expectStreamTextOnce(onStream, 'Checked input.ts. Remaining: answer.');
  });

  it('should correct an unavailable-tool loop in-session, then recover a repeated fingerprint in one fresh session', async () => {
    const { OpenCodeClient } = await import('../infra/opencode/client.js');
    const loopStream = new MockEventStream([
      sensitiveToolPartUpdated('session-a', 'correction-secret-tool', 'correction-private-token'),
      textPartUpdated('session-a', 'correction-tail', 'correction retry tail'),
      reasoningPartUpdated('session-a', 'correction-reasoning', 'correction reasoning tail'),
      unavailableToolErrorEvent('tool-part-1', 'call-1', 'run'),
      unavailableToolErrorEvent('tool-part-2', 'call-2', 'run'),
    ], 'session-a');
    const correctionStream = new MockEventStream([
      sensitiveToolPartUpdated('session-a', 'fresh-secret-tool', 'fresh-private-token'),
      textPartUpdated('session-a', 'fresh-tail', 'fresh retry tail'),
      reasoningPartUpdated('session-a', 'fresh-reasoning', 'fresh reasoning tail'),
      unavailableToolErrorEvent('tool-part-3', 'call-3', 'run'),
      unavailableToolErrorEvent('tool-part-4', 'call-4', 'run'),
    ], 'session-a');
    const recoveredStream = new MockEventStream([
      {
        type: 'message.part.updated',
        properties: { part: { id: 'p-1', sessionID: 'session-b', type: 'text', text: 'done via bash' }, delta: 'done via bash' },
      },
      { type: 'session.idle', properties: { sessionID: 'session-b' } },
    ], 'session-b');
    const subscribe = vi.fn()
      .mockResolvedValueOnce({ stream: loopStream })
      .mockResolvedValueOnce({ stream: correctionStream })
      .mockResolvedValueOnce({ stream: recoveredStream });
    const sessionCreate = vi.fn()
      .mockResolvedValueOnce({ data: { id: 'session-a' } })
      .mockResolvedValueOnce({ data: { id: 'session-b' } });
    const promptAsync = vi.fn().mockResolvedValue(undefined);
    const abort = successfulSessionAbort();
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn().mockResolvedValue({ data: {} }) },
        session: { create: sessionCreate, promptAsync, abort },
        event: { subscribe },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });

    const client = new OpenCodeClient();
    const onStream = vi.fn();
    const result = await client.call('coder', 'implement it', {
      cwd: '/tmp',
      model: 'opencode/big-pickle',
      onStream,
    });

    expect(result.status).toBe('done');
    // Throw away the original session and return the new fresh session ID up
    expect(result.sessionId).toBe('session-b');
    expect(sessionCreate).toHaveBeenCalledTimes(2);
    expect(promptAsync).toHaveBeenCalledTimes(3);
    expect(abort).toHaveBeenCalledTimes(2);
    expect(promptAsync.mock.calls.map(([payload]) => (payload as { sessionID: string }).sessionID)).toEqual([
      'session-a',
      'session-a',
      'session-b',
    ]);
    const correctionText = promptTextOfCall(promptAsync, 1);
    expect(correctionText).toContain('unavailable tool "run"');
    expect(correctionText).toContain('"bash", "edit", "glob", "grep"');
    expect(correctionText).not.toContain('implement it');
    const retryText = promptTextOfCall(promptAsync, 2);
    expect(retryText).toContain('implement it');
    if (promptAsync.mock.invocationCallOrder[1] === undefined || promptAsync.mock.invocationCallOrder[2] === undefined) {
      throw new Error('Expected correction and fresh-session prompt calls');
    }
    expect(abort.mock.invocationCallOrder[0]).toBeLessThan(promptAsync.mock.invocationCallOrder[1]);
    expect(abort.mock.invocationCallOrder[1]).toBeLessThan(promptAsync.mock.invocationCallOrder[2]);
    expectStreamTextOnce(onStream, 'correction retry tail');
    expectStreamTextOnce(onStream, 'fresh retry tail');
    expectStreamThinkingOnce(onStream, 'correction reasoning tail');
    expectStreamThinkingOnce(onStream, 'fresh reasoning tail');
    expect(JSON.stringify(onStream.mock.calls)).not.toContain('correction-private-token');
    expect(JSON.stringify(onStream.mock.calls)).not.toContain('fresh-private-token');
  });

  it('should keep a resumed session for correction and discard it only after the fingerprint repeats', async () => {
    const { OpenCodeClient } = await import('../infra/opencode/client.js');
    const loopStream = new MockEventStream([
      unavailableToolErrorEvent('tool-part-1', 'call-1', 'run'),
      unavailableToolErrorEvent('tool-part-2', 'call-2', 'run'),
    ], 'session-old');
    const correctionStream = new MockEventStream([
      unavailableToolErrorEvent('tool-part-3', 'call-3', 'run'),
      unavailableToolErrorEvent('tool-part-4', 'call-4', 'run'),
    ], 'session-old');
    const recoveredStream = new MockEventStream([
      { type: 'session.idle', properties: { sessionID: 'session-fresh-run' } },
    ], 'session-fresh-run');
    const subscribe = vi.fn()
      .mockResolvedValueOnce({ stream: loopStream })
      .mockResolvedValueOnce({ stream: correctionStream })
      .mockResolvedValueOnce({ stream: recoveredStream });
    const sessionCreate = vi.fn().mockResolvedValue({ data: { id: 'session-fresh-run' } });
    const promptAsync = vi.fn().mockResolvedValue(undefined);
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn().mockResolvedValue({ data: {} }) },
        session: { create: sessionCreate, promptAsync, abort: successfulSessionAbort() },
        event: { subscribe },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });

    const client = new OpenCodeClient();
    const result = await client.call('coder', 'implement it', {
      cwd: '/tmp',
      model: 'opencode/big-pickle',
      sessionId: 'session-old',
    });

    expect(result.status).toBe('done');
    expect(result.sessionId).toBe('session-fresh-run');
    // Initials and connection only create freesh after resuming the same print
    expect(sessionCreate).toHaveBeenCalledTimes(1);
    expect(promptAsync.mock.calls[0]?.[0]).toMatchObject({ sessionID: 'session-old' });
    expect(promptAsync.mock.calls[1]?.[0]).toMatchObject({ sessionID: 'session-old' });
    expect(promptAsync.mock.calls[2]?.[0]).toMatchObject({ sessionID: 'session-fresh-run' });
    expect(promptTextOfCall(promptAsync, 1)).not.toContain('implement it');
    expect(promptTextOfCall(promptAsync, 2)).toContain('implement it');
  });

  it('should fail after correction and the single fresh recovery both repeat the same fingerprint', async () => {
    const { OpenCodeClient } = await import('../infra/opencode/client.js');
    const firstLoop = new MockEventStream([
      unavailableToolErrorEvent('tool-part-1', 'call-1', 'run'),
      unavailableToolErrorEvent('tool-part-2', 'call-2', 'run'),
    ], 'session-a');
    const correctionLoop = new MockEventStream([
      unavailableToolErrorEvent('tool-part-3', 'call-3', 'run'),
      unavailableToolErrorEvent('tool-part-4', 'call-4', 'run'),
    ], 'session-a');
    const freshLoop = new MockEventStream([
      unavailableToolErrorEvent('tool-part-5', 'call-5', 'run'),
      unavailableToolErrorEvent('tool-part-6', 'call-6', 'run'),
    ], 'session-fresh');
    const subscribe = vi.fn()
      .mockResolvedValueOnce({ stream: firstLoop })
      .mockResolvedValueOnce({ stream: correctionLoop })
      .mockResolvedValueOnce({ stream: freshLoop });
    const sessionCreate = vi.fn()
      .mockResolvedValueOnce({ data: { id: 'session-a' } })
      .mockResolvedValueOnce({ data: { id: 'session-fresh' } });
    const promptAsync = vi.fn().mockResolvedValue(undefined);
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn().mockResolvedValue({ data: {} }) },
        session: { create: sessionCreate, promptAsync, abort: successfulSessionAbort() },
        event: { subscribe },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });

    const client = new OpenCodeClient();
    const result = await client.call('coder', 'implement it', {
      cwd: '/tmp',
      model: 'opencode/big-pickle',
    });

    // Resuscion after using control and freesh is telmalt 3 att.
    expect(result.status).toBe('error');
    expect(result.content).toContain('run');
    expect(promptAsync).toHaveBeenCalledTimes(3);
    expect(sessionCreate).toHaveBeenCalledTimes(2);
    expect(promptAsync.mock.calls.map(([payload]) => (payload as { sessionID: string }).sessionID)).toEqual([
      'session-a',
      'session-a',
      'session-fresh',
    ]);
    expect(promptTextOfCall(promptAsync, 1)).not.toContain('implement it');
    expect(promptTextOfCall(promptAsync, 2)).toContain('implement it');
  });

  it('should make a different fingerprint terminal after the fresh recovery has been used', async () => {
    const { OpenCodeClient } = await import('../infra/opencode/client.js');
    const firstLoop = new MockEventStream([
      unavailableToolErrorEvent('tool-part-1', 'call-1', 'run'),
      unavailableToolErrorEvent('tool-part-2', 'call-2', 'run'),
    ], 'session-a');
    const correctionLoop = new MockEventStream([
      unavailableToolErrorEvent('tool-part-3', 'call-3', 'run'),
      unavailableToolErrorEvent('tool-part-4', 'call-4', 'run'),
    ], 'session-a');
    const invalidArgumentError = 'The read tool was called with invalid arguments: SchemaError(Expected string)';
    const freshLoop = new MockEventStream(Array.from({ length: 4 }, (_, index) => ({
      type: 'message.part.updated',
      properties: {
        part: {
          id: `invalid-part-${index}`,
          type: 'tool',
          callID: `invalid-call-${index}`,
          tool: 'read',
          state: { status: 'error', input: {}, error: invalidArgumentError },
        },
      },
    })), 'session-fresh');
    const unexpectedCorrection = new MockEventStream([
      textPartUpdated('session-fresh', 'unexpected', 'incorrectly recovered'),
      sessionIdle('session-fresh'),
    ], 'session-fresh');
    const subscribe = vi.fn()
      .mockResolvedValueOnce({ stream: firstLoop })
      .mockResolvedValueOnce({ stream: correctionLoop })
      .mockResolvedValueOnce({ stream: freshLoop })
      .mockResolvedValueOnce({ stream: unexpectedCorrection });
    const promptAsync = vi.fn().mockResolvedValue(undefined);
    const sessionCreate = vi.fn()
      .mockResolvedValueOnce({ data: { id: 'session-a' } })
      .mockResolvedValueOnce({ data: { id: 'session-fresh' } });
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn().mockResolvedValue({ data: {} }) },
        session: { create: sessionCreate, promptAsync, abort: successfulSessionAbort() },
        event: { subscribe },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });

    const result = await new OpenCodeClient().call('coder', 'implement it', {
      cwd: '/tmp',
      model: 'opencode/big-pickle',
    });

    expect(result.status).toBe('error');
    expect(result.content).toContain('invalid tool argument loop');
    expect(promptAsync).toHaveBeenCalledTimes(3);
    expect(subscribe).toHaveBeenCalledTimes(3);
    expect(sessionCreate).toHaveBeenCalledTimes(2);
  });

  it('should quote todo_write and advertise the observed tool set in its correction', async () => {
    const { OpenCodeClient } = await import('../infra/opencode/client.js');
    const loopStream = new MockEventStream([
      unavailableToolErrorEvent('tool-part-1', 'call-1', 'todo_write'),
      unavailableToolErrorEvent('tool-part-2', 'call-2', 'todo_write'),
    ], 'session-todo');
    const recoveredStream = new MockEventStream([
      { type: 'session.idle', properties: { sessionID: 'session-todo' } },
    ], 'session-todo');
    const subscribe = vi.fn()
      .mockResolvedValueOnce({ stream: loopStream })
      .mockResolvedValueOnce({ stream: recoveredStream });
    const promptAsync = vi.fn().mockResolvedValue(undefined);
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn().mockResolvedValue({ data: {} }) },
        session: { create: vi.fn().mockResolvedValue({ data: { id: 'session-todo' } }), promptAsync, abort: successfulSessionAbort() },
        event: { subscribe },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });

    const client = new OpenCodeClient();
    const result = await client.call('coder', 'track the plan', {
      cwd: '/tmp',
      model: 'opencode/big-pickle',
    });

    expect(result.status).toBe('done');
    const correctionText = promptTextOfCall(promptAsync, 1);
    expect(correctionText).toContain('unavailable tool "todo_write"');
    expect(correctionText).toContain('"todowrite"');
    expect(correctionText).not.toContain('track the plan');
    expect(promptAsync).toHaveBeenCalledTimes(2);
  });

  it('should not invent a semantic mapping for an unknown hallucinated tool name', async () => {
    const { OpenCodeClient } = await import('../infra/opencode/client.js');
    const loopStream = new MockEventStream([
      unavailableToolErrorEvent('tool-part-1', 'call-1', 'execute_shell'),
      unavailableToolErrorEvent('tool-part-2', 'call-2', 'execute_shell'),
    ], 'session-unknown');
    const recoveredStream = new MockEventStream([
      { type: 'session.idle', properties: { sessionID: 'session-unknown' } },
    ], 'session-unknown');
    const subscribe = vi.fn()
      .mockResolvedValueOnce({ stream: loopStream })
      .mockResolvedValueOnce({ stream: recoveredStream });
    const promptAsync = vi.fn().mockResolvedValue(undefined);
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn().mockResolvedValue({ data: {} }) },
        session: { create: vi.fn().mockResolvedValue({ data: { id: 'session-unknown' } }), promptAsync, abort: successfulSessionAbort() },
        event: { subscribe },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });

    const client = new OpenCodeClient();
    const result = await client.call('coder', 'run the build', {
      cwd: '/tmp',
      model: 'opencode/big-pickle',
    });

    expect(result.status).toBe('done');
    const correctionText = promptTextOfCall(promptAsync, 1);
    expect(correctionText).toContain('"execute_shell"');
    expect(correctionText).not.toContain('Use "bash"');
    expect(correctionText).toContain('"bash", "edit", "glob", "grep"');
    expect(correctionText).not.toContain('run the build');
  });

  it('should advertise only observed tools when bash is not enabled', async () => {
    const { OpenCodeClient } = await import('../infra/opencode/client.js');
    const loopStream = new MockEventStream([
      // In a review step without bash, the bucket list doesn't show up.
      unavailableToolErrorEvent('tool-part-1', 'call-1', 'run', 'glob, grep, invalid, read, skill'),
      unavailableToolErrorEvent('tool-part-2', 'call-2', 'run', 'glob, grep, invalid, read, skill'),
    ], 'session-no-bash');
    const recoveredStream = new MockEventStream([
      { type: 'session.idle', properties: { sessionID: 'session-no-bash' } },
    ], 'session-no-bash');
    const subscribe = vi.fn()
      .mockResolvedValueOnce({ stream: loopStream })
      .mockResolvedValueOnce({ stream: recoveredStream });
    const promptAsync = vi.fn().mockResolvedValue(undefined);
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn().mockResolvedValue({ data: {} }) },
        session: { create: vi.fn().mockResolvedValue({ data: { id: 'session-no-bash' } }), promptAsync, abort: successfulSessionAbort() },
        event: { subscribe },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });

    const client = new OpenCodeClient();
    const result = await client.call('reviewer', 'review the diff', {
      cwd: '/tmp',
      model: 'opencode/big-pickle',
      // Resimulate current_tools for review-steps without bash
      allowedTools: ['read', 'glob', 'grep'],
    });

    expect(result.status).toBe('done');
    const correctionText = promptTextOfCall(promptAsync, 1);
    expect(correctionText).toContain('"run"');
    expect(correctionText).not.toContain('Use "bash"');
    expect(correctionText).toContain('"glob", "grep", "read", "skill"');
    expect(correctionText).not.toContain('"list"');
    expect(correctionText).not.toContain('"bash"');
  });

  it('should not advertise todowrite when it is absent from the observed tool set', async () => {
    const { OpenCodeClient } = await import('../infra/opencode/client.js');
    const loopStream = new MockEventStream([
      unavailableToolErrorEvent('tool-part-1', 'call-1', 'todo_write', 'glob, grep, invalid, read, skill'),
      unavailableToolErrorEvent('tool-part-2', 'call-2', 'todo_write', 'glob, grep, invalid, read, skill'),
    ], 'session-no-todo');
    const recoveredStream = new MockEventStream([
      { type: 'session.idle', properties: { sessionID: 'session-no-todo' } },
    ], 'session-no-todo');
    const subscribe = vi.fn()
      .mockResolvedValueOnce({ stream: loopStream })
      .mockResolvedValueOnce({ stream: recoveredStream });
    const promptAsync = vi.fn().mockResolvedValue(undefined);
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn().mockResolvedValue({ data: {} }) },
        session: { create: vi.fn().mockResolvedValue({ data: { id: 'session-no-todo' } }), promptAsync, abort: successfulSessionAbort() },
        event: { subscribe },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });

    const client = new OpenCodeClient();
    const result = await client.call('reviewer', 'review the diff', {
      cwd: '/tmp',
      model: 'opencode/big-pickle',
      allowedTools: ['read', 'glob', 'grep'],
    });

    expect(result.status).toBe('done');
    const correctionText = promptTextOfCall(promptAsync, 1);
    expect(correctionText).toContain('"todo_write"');
    expect(correctionText).not.toContain('Use "todowrite"');
    expect(correctionText).toContain('"glob", "grep", "read", "skill"');
    expect(correctionText).not.toContain('"todowrite"');
  });

  it('should apply correction, fresh recovery, then terminal failure to an invalid-argument loop', async () => {
    const { OpenCodeClient } = await import('../infra/opencode/client.js');
    const events = [1, 2, 3, 4].map((n) => ({
      type: 'message.part.updated',
      properties: {
        part: {
          id: `tool-part-${n}`,
          type: 'tool',
          callID: `call-${n}`,
          tool: 'read',
          state: {
            status: 'error',
            input: {},
            error: `Required argument 'filePath' is missing or invalid (variant ${'x'.repeat(n)})`,
          },
        },
      },
    }));
    const promptAsync = vi.fn().mockResolvedValue(undefined);
    const sessionCreate = vi.fn()
      .mockResolvedValueOnce({ data: { id: 'session-invalid-arg' } })
      .mockResolvedValueOnce({ data: { id: 'session-invalid-arg-fresh' } });
    let subscription = 0;
    const subscribe = vi.fn().mockImplementation(() => {
      subscription += 1;
      const sessionID = sessionCreate.mock.calls.length > 1
        ? 'session-invalid-arg-fresh'
        : 'session-invalid-arg';
      const attemptEvents = events.map((event) => ({
        ...event,
        properties: {
          ...event.properties,
          part: {
            ...event.properties.part,
            id: `${event.properties.part.id}-${subscription}`,
            callID: `${event.properties.part.callID}-${subscription}`,
          },
        },
      }));
      return Promise.resolve({ stream: new MockEventStream(attemptEvents, sessionID) });
    });
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn().mockResolvedValue({ data: {} }) },
        session: { create: sessionCreate, promptAsync, abort: successfulSessionAbort() },
        event: { subscribe },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });

    const client = new OpenCodeClient();
    const result = await client.call('coder', 'read files', {
      cwd: '/tmp',
      model: 'opencode/big-pickle',
    });

    expect(result.status).toBe('error');
    expect(result.content).toContain('invalid tool argument loop');
    expect(promptAsync).toHaveBeenCalledTimes(3);
    expect(sessionCreate).toHaveBeenCalledTimes(2);
    expect(promptTextOfCall(promptAsync, 1)).not.toContain('read files');
    expect(promptTextOfCall(promptAsync, 2)).toContain('read files');
  });

  it('Two general errors with less than a continuous threshold will be completed', async () => {
      const { OpenCodeClient } = await import('../infra/opencode/client.js');
      const events = [
        {
          type: 'message.part.updated',
          properties: {
            part: {
              id: 'tool-part-1',
              type: 'tool',
              callID: 'call-1',
              tool: 'read',
              state: { status: 'error', input: {}, error: 'file not found: /a' },
            },
          },
        },
        {
          type: 'message.part.updated',
          properties: {
            part: {
              id: 'tool-part-2',
              type: 'tool',
              callID: 'call-2',
              tool: 'grep',
              state: { status: 'error', input: {}, error: 'pattern failed to compile' },
            },
          },
        },
        { type: 'session.idle', properties: { sessionID: 'session-budget-x' } },
      ];
      const promptAsync = vi.fn().mockResolvedValue(undefined);
      createOpencodeMock.mockResolvedValue({
        client: {
          instance: { dispose: vi.fn().mockResolvedValue({ data: {} }) },
          session: { create: vi.fn().mockResolvedValue({ data: { id: 'session-budget-x' } }), promptAsync, abort: successfulSessionAbort() },
          event: { subscribe: vi.fn().mockResolvedValue({ stream: new MockEventStream(events, 'session-budget-x') }) },
          permission: { reply: vi.fn() },
        },
        server: { close: vi.fn() },
      });

      const client = new OpenCodeClient();
      const result = await client.call('coder', 'explore', {
        cwd: '/tmp',
        model: 'opencode/big-pickle',
      });

      expect(result.status).toBe('done');
      expect(promptAsync).toHaveBeenCalledTimes(1);
  });

  it('should keep the unavailable-tool recovery slot even after the transient budget is consumed', async () => {
    const { OpenCodeClient } = await import('../infra/opencode/client.js');
    const emptyStream = () => new MockEventStream([], 'session-late');
    const loopStream = new MockEventStream([
      unavailableToolErrorEvent('tool-part-1', 'call-1', 'run'),
      unavailableToolErrorEvent('tool-part-2', 'call-2', 'run'),
    ], 'session-late');
    const successStream = new MockEventStream([
      { type: 'session.idle', properties: { sessionID: 'session-late' } },
    ], 'session-late');
    const subscribe = vi.fn()
      .mockResolvedValueOnce({ stream: emptyStream() })
      .mockResolvedValueOnce({ stream: emptyStream() })
      .mockResolvedValueOnce({ stream: loopStream })
      .mockResolvedValueOnce({ stream: successStream });
    const promptAsync = vi.fn()
      .mockRejectedValueOnce(new Error('transport error'))
      .mockRejectedValueOnce(new Error('transport error'))
      .mockResolvedValue(undefined);
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn().mockResolvedValue({ data: {} }) },
        session: { create: vi.fn().mockResolvedValue({ data: { id: 'session-late' } }), promptAsync, abort: successfulSessionAbort() },
        event: { subscribe },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });

    const client = new OpenCodeClient();
    const result = await client.call('coder', 'implement it', {
      cwd: '/tmp',
      model: 'opencode/big-pickle',
    });

    // We're not going to do that. We're not going to do that.
    expect(result.status).toBe('done');
    expect(promptAsync).toHaveBeenCalledTimes(4);
    expect(promptTextOfCall(promptAsync, 3)).toContain('"run"');
  });

  it('should safely quote a hostile hallucinated tool name in the retry preamble', async () => {
    const { OpenCodeClient } = await import('../infra/opencode/client.js');
    const hostileTool = 'bad"tool\nname';
    const loopStream = new MockEventStream([
      unavailableToolErrorEvent('tool-part-1', 'call-1', hostileTool),
      unavailableToolErrorEvent('tool-part-2', 'call-2', hostileTool),
    ], 'session-hostile');
    const recoveredStream = new MockEventStream([
      { type: 'session.idle', properties: { sessionID: 'session-hostile' } },
    ], 'session-hostile');
    const subscribe = vi.fn()
      .mockResolvedValueOnce({ stream: loopStream })
      .mockResolvedValueOnce({ stream: recoveredStream });
    const promptAsync = vi.fn().mockResolvedValue(undefined);
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn().mockResolvedValue({ data: {} }) },
        session: { create: vi.fn().mockResolvedValue({ data: { id: 'session-hostile' } }), promptAsync, abort: successfulSessionAbort() },
        event: { subscribe },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });

    const client = new OpenCodeClient();
    const result = await client.call('coder', 'implement it', {
      cwd: '/tmp',
      model: 'opencode/big-pickle',
    });

    expect(result.status).toBe('done');
    const retryText = promptTextOfCall(promptAsync, 1);
    // Quotation by JSON.stringify:
    // Never break the structure of the predecessor
    expect(retryText).toContain(JSON.stringify(hostileTool));
    expect(retryText).not.toContain('a tool named bad"tool');
  });

  /** Systems 4 Test Common: The event column is flowing call I’ll only return the result */
  async function runBudgetScenario(sessionId: string, events: unknown[]): Promise<import('../core/models/index.js').AgentResponse> {
    const { OpenCodeClient } = await import('../infra/opencode/client.js');
    const stream = new MockEventStream([
      ...events,
      { type: 'session.idle', properties: { sessionID: sessionId } },
    ], sessionId);
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn().mockResolvedValue({ data: {} }) },
        session: {
          create: vi.fn().mockResolvedValue({ data: { id: sessionId } }),
          promptAsync: vi.fn().mockResolvedValue(undefined),
          abort: successfulSessionAbort(),
        },
        event: { subscribe: vi.fn().mockResolvedValue({ stream }) },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });
    return new OpenCodeClient().call('coder', 'do it', {
      cwd: '/tmp',
      model: 'opencode/big-pickle',
      interactionTimeoutMs: 500,
    });
  }

  it('should complete normally when message cycles stay under the budget', async () => {
    process.env.TAKT_OPENCODE_MESSAGE_CYCLE_BUDGET = '5';
    try {
      const result = await runBudgetScenario('session-under', [...Array.from({ length: 4 }, (_, i) => ({
        type: 'message.updated',
        properties: { info: { id: `message-${i}`, sessionID: 'session-under', role: 'assistant', time: { completed: 1000 + i } } },
      })), {
        type: 'message.part.updated',
        properties: { part: { id: 'p-t', type: 'text', text: 'done', sessionID: 'session-under' } },
      }]);

      // If it's under budget, we'll do it normally.
      expect(result.status).toBe('done');
    } finally {
      delete process.env.TAKT_OPENCODE_MESSAGE_CYCLE_BUDGET;
    }
  });

  it('should complete normally when rotating tool errors stay under the consecutive threshold', async () => {
      const result = await runBudgetScenario('session-under2', [...['read', 'write', 'glob', 'grep', 'list'].map((tool, i) => ({
        type: 'message.part.updated',
        properties: {
          part: {
            id: `u${i}`, type: 'tool', tool, callID: `u${i}`, sessionID: 'session-under2',
            state: { status: 'error', error: `The ${tool} tool was called with invalid arguments: SchemaError(x)` },
          },
        },
      })), {
        type: 'message.part.updated',
        properties: { part: { id: 'p-t2', type: 'text', text: 'done', sessionID: 'session-under2' } },
      }]);

      // The specified consecive=10 and the same tool locale won't be the same in a row.
      expect(result.status).toBe('done');
  });

  it('should stop a degenerate text-fragment loop via the message cycle budget', async () => {
    process.env.TAKT_OPENCODE_MESSAGE_CYCLE_BUDGET = '5';
    try {
      const result = await runBudgetScenario('session-spin', Array.from({ length: 6 }, (_, i) => ({
        type: 'message.updated',
        properties: { info: { id: `message-${i}`, sessionID: 'session-spin', role: 'assistant', time: { completed: 1000 + i } } },
      })));

      expect(result.status).toBe('error');
      expect(result.error).toContain('message cycle budget exceeded');
    } finally {
      delete process.env.TAKT_OPENCODE_MESSAGE_CYCLE_BUDGET;
    }
  });

  it('should not stop long healthy work that keeps completing tool calls', async () => {
    process.env.TAKT_OPENCODE_MESSAGE_CYCLE_BUDGET = '5';
    try {
      // We'll double the budget cycle between successful tool calls.
      // In an implementation that will end up with a total cycle number, the implementation that falls here: 90,000 lines of implementation.
      const events = Array.from({ length: 10 }, (_, i) => ([
        {
          type: 'message.part.updated',
          properties: {
            part: {
              type: 'tool', id: `tool-${i}`, callID: `call-${i}`, tool: 'read',
              sessionID: 'session-healthy', messageID: `msg-${i}`,
              state: { status: 'completed', input: {}, output: 'ok', title: 'read' },
            },
          },
        },
        {
          type: 'message.updated',
          properties: { info: { id: `message-${i}`, sessionID: 'session-healthy', role: 'assistant', time: { completed: 1000 + i } } },
        },
      ])).flat();

      const result = await runBudgetScenario('session-healthy', events);

      expect(result.status).toBe('done');
    } finally {
      delete process.env.TAKT_OPENCODE_MESSAGE_CYCLE_BUDGET;
    }
  });

  it('Six rotational errors will be completed without reaching a continuous threshold', async () => {
      const result = await runBudgetScenario('session-degenerate', ['read', 'write', 'glob', 'grep', 'list', 'edit'].map((tool, i) => ({
        type: 'message.part.updated',
        properties: {
          part: {
            id: `c${i}`, type: 'tool', tool, callID: `c${i}`, sessionID: 'session-degenerate',
            state: { status: 'error', error: `The ${tool} tool was called with invalid arguments: SchemaError(x)` },
          },
        },
      })));

      expect(result.status).toBe('done');
  });

  it('should not trip the invalid-argument loop across interleaved unavailable errors', async () => {
    const { OpenCodeClient } = await import('../infra/opencode/client.js');
    const INVALID = 'The read tool was called with invalid arguments: SchemaError(Expected string)';
    const UNAVAILABLE = 'unavailable tool: fetch';
    const toolError = (id: string, tool: string, error: string) => ({
      type: 'message.part.updated',
      properties: { part: { id, type: 'tool', tool, callID: id, state: { status: 'error', error } } },
    });
    // Invalid x3 → unavailable x1 → invalid x1:
    // Unavailable Unobservable
    const stream = new MockEventStream([
      toolError('c1', 'read', INVALID),
      toolError('c2', 'read', INVALID),
      toolError('c3', 'read', INVALID),
      toolError('c4', 'fetch', UNAVAILABLE),
      toolError('c5', 'read', INVALID),
      {
        type: 'message.part.updated',
        properties: { part: { id: 'p-text', sessionID: 'session-mixed', type: 'text', text: 'done' }, delta: 'done' },
      },
      { type: 'session.idle', properties: { sessionID: 'session-mixed' } },
    ], 'session-mixed');
    createOpencodeMock.mockResolvedValue({
      client: {
        instance: { dispose: vi.fn().mockResolvedValue({ data: {} }) },
        session: {
          create: vi.fn().mockResolvedValue({ data: { id: 'session-mixed' } }),
          promptAsync: vi.fn().mockResolvedValue(undefined),
          abort: successfulSessionAbort(),
        },
        event: { subscribe: vi.fn().mockResolvedValue({ stream }) },
        permission: { reply: vi.fn() },
      },
      server: { close: vi.fn() },
    });

    const result = await new OpenCodeClient().call('coder', 'do it', {
      cwd: '/tmp',
      model: 'opencode/big-pickle',
    });

    // false continuous test, not error, not complete.
    expect(result.status).toBe('done');
  });
});
