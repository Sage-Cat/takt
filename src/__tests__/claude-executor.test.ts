vi.mock('../infra/managed-providers/loader.js', () => import('./helpers/managed-sdk.js'));
/**
 * Claude SDK executor layer tests.
 *
 * Covers:
 * - SdkOptionsBuilder — outputSchema → outputFormat conversion and env wiring
 * - QueryExecutor — structured_output extraction, abortSignal wiring,
 *   rate limit cause preservation
 * - sdkMessageToStreamEvent — SDK message → stream event conversion
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { delimiter, dirname } from 'node:path';
import type { ClaudeSpawnOptions, StreamEvent } from '../infra/claude/types.js';
import type { HookInput, Options, SDKUserMessage, SDKSystemMessage } from '@anthropic-ai/claude-agent-sdk';

const {
  queryMock,
  interruptMock,
  AbortErrorMock,
  warnMock,
} = vi.hoisted(() => {
  class AbortErrorMock extends Error {
    constructor(message?: string) {
      super(message);
      this.name = 'AbortError';
    }
  }

  return {
    queryMock: vi.fn(),
    interruptMock: vi.fn(async () => {}),
    warnMock: vi.fn(),
    AbortErrorMock,
  };
});

vi.mock('@anthropic-ai/claude-agent-sdk', async (importOriginal) => ({
  ...await importOriginal<typeof import('@anthropic-ai/claude-agent-sdk')>(),
  query: queryMock,
  AbortError: AbortErrorMock,
}));

vi.mock('../shared/utils/index.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../shared/utils/index.js')>();
  return {
    ...original,
    createLogger: vi.fn().mockReturnValue({
      debug: vi.fn(),
      info: vi.fn(),
      warn: warnMock,
      error: vi.fn(),
    }),
  };
});

import { QueryExecutor } from '../infra/claude/executor.js';
import * as managedLoader from '../infra/managed-providers/loader.js';
import { buildSdkOptions } from '../infra/claude/options-builder.js';
import { getActiveQueryCount } from '../infra/claude/query-manager.js';
import { sdkMessageToStreamEvent } from '../infra/claude/stream-converter.js';
import { ClaudeProvider } from '../infra/providers/claude.js';
import { createManagerTurnExecutor } from '../features/manager/turnExecutor.js';
import { TAKT_MANAGER_MCP_SERVER_NAME } from '../features/manager/managerMcp.js';
import { TAKT_MCP_MANAGER_TOOL_NAMES } from '../features/mcp/server.js';

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe('SDK permission mode negotiation', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  const init = (permissionMode: SDKSystemMessage['permissionMode']): SDKSystemMessage => ({
    type: 'system', subtype: 'init', permissionMode,
    session_id: 'test-session', uuid: '00000000-0000-4000-8000-000000000001',
    apiKeySource: 'none', claude_code_version: 'test', cwd: '/tmp/project',
    tools: ['Bash'], mcp_servers: [], model: 'test', slash_commands: [],
    output_style: 'default', skills: [], plugins: [],
  });
  const result = { type: 'result', subtype: 'success', result: 'done' };

  function requestTool(options: Options, toolName: string) {
    const barrier = options.hooks?.PreToolUse?.find(({ matcher }) => matcher === undefined)?.hooks[0];
    expect(barrier).toBeTypeOf('function');
    expect(options.hooks?.PreToolUse?.some(({ matcher }) => matcher === 'AskUserQuestion')).toBe(true);
    return Promise.resolve(barrier!({
      hook_event_name: 'PreToolUse', session_id: 'test-session', transcript_path: '/tmp/transcript',
      cwd: '/tmp/project', tool_name: toolName, tool_input: {}, tool_use_id: 'tool',
    }, 'tool', { signal: new AbortController().signal }));
  }

  it.each([undefined, 'saved-session'].flatMap((sessionId) => [false, true].map((rejects) => ({ sessionId, rejects }))))(
    'blocks an independent CLI tool request until negotiation settles (resume: $sessionId, rejects: $rejects)', async ({ sessionId, rejects }) => {
    const q = createMockQuery([init('default'), result]);
    let startSwitch!: () => void;
    const switching = new Promise<void>((resolve) => { startSwitch = resolve; });
    let finishSwitch!: () => void;
    const switched = new Promise<void>((resolve) => { finishSwitch = resolve; });
    const order: string[] = [];
    q.setPermissionMode.mockImplementationOnce(async () => {
      startSwitch(); await switched;
      order.push('switch settled');
      if (rejects) throw new Error('auto disabled by policy');
    });
    const executeTool = vi.fn();
    let toolRequest!: Promise<void>;
    queryMock.mockImplementationOnce(({ options }: { options: Options }) => {
      // SDK control callbacks run independently of the SDK message iterator.
      toolRequest = Promise.all(['Bash', 'Read', 'mcp__takt__get_goal'].map((name) => requestTool(options, name)))
        .then((outputs) => { order.push('tool released'); executeTool(outputs); });
      return q;
    });
    const running = new QueryExecutor().execute('run', { cwd: '/tmp/project', permissionMode: 'full', sessionId });
    try {
      await switching;
      expect(q.setPermissionMode).toHaveBeenCalledExactlyOnceWith('auto');
      expect(executeTool).not.toHaveBeenCalled();
      expect(warnMock).toHaveBeenCalledWith(expect.any(String), {
        requestedMode: 'bypassPermissions', actualMode: 'default', targetMode: 'auto',
      });
      expect(queryMock.mock.calls[0]![0].options.resume).toBe(sessionId);
    } finally { finishSwitch(); }
    expect(await running).toMatchObject({ success: true, content: 'done' });
    await toolRequest;
    expect(executeTool).toHaveBeenCalledExactlyOnceWith([{ continue: true }, { continue: true }, { continue: true }]);
    expect(order).toEqual(['switch settled', 'tool released']);
  });

  it('releases the CLI hook at a bypass init without waiting for query completion', async () => {
    let toolRequest!: Promise<unknown>;
    const q = {
      setPermissionMode: vi.fn(), interrupt: vi.fn(async () => {}),
      async *[Symbol.asyncIterator]() {
        yield init('bypassPermissions');
        expect(await toolRequest).toEqual({ continue: true });
        yield result;
      },
    };
    queryMock.mockImplementationOnce(({ options }: { options: Options }) => {
      toolRequest = requestTool(options, 'Bash');
      return q;
    });
    expect(await new QueryExecutor().execute('run', { cwd: '/tmp/project', permissionMode: 'full' })).toMatchObject({ success: true });
    expect(q.setPermissionMode).not.toHaveBeenCalled();
  });

  it.each(['result', 'eof', 'stream-error', 'startup-error', 'abort'] as const)('releases pending CLI hooks when %s ends a query without init', async (outcome) => {
    let toolRequest!: Promise<unknown>;
    let queryStarted!: () => void;
    const started = new Promise<void>((resolve) => { queryStarted = resolve; });
    const controller = new AbortController();
    const q = {
      setPermissionMode: vi.fn(), interrupt: vi.fn(async () => {}),
      async *[Symbol.asyncIterator]() {
        if (outcome === 'eof') return;
        if (outcome === 'stream-error') throw new Error('stream failed');
        if (outcome === 'abort') await toolRequest;
        yield result;
      },
    };
    queryMock.mockImplementationOnce(({ options }: { options: Options }) => {
      toolRequest = requestTool(options, 'Bash');
      queryStarted();
      if (outcome === 'startup-error') throw new Error('startup failed');
      return q;
    });
    const running = new QueryExecutor().execute('run', { cwd: '/tmp/project', permissionMode: 'full', abortSignal: controller.signal });
    await started;
    if (outcome === 'abort') controller.abort();
    const response = await running;
    expect(response.success).toBe(outcome === 'result');
    expect(await toolRequest).toEqual({ continue: true });
    expect(q.setPermissionMode).not.toHaveBeenCalled();
  });

  it.each([
    { options: { permissionMode: 'full' as const }, actual: 'bypassPermissions' as const },
    { options: { permissionMode: 'readonly' as const }, actual: 'default' as const },
    { options: { permissionMode: 'edit' as const }, actual: 'acceptEdits' as const },
    { options: {}, actual: 'default' as const },
  ])('leaves the permission mode unchanged when no bypass downgrade occurred: %j', async ({ options, actual }) => {
    const q = createMockQuery([init(actual), result]);
    queryMock.mockReturnValue(q);
    expect(await new QueryExecutor().execute('run', { cwd: '/tmp/project', ...options })).toMatchObject({ success: true });
    expect(q.setPermissionMode).not.toHaveBeenCalled();
    expect(warnMock).not.toHaveBeenCalled();
    if (options.permissionMode !== 'full') {
      expect(queryMock.mock.calls[0]![0].options.hooks.PreToolUse.every(({ matcher }: { matcher?: string }) => matcher !== undefined)).toBe(true);
    }
  });

  it('uses the resolved SDK mode for an explicit bypass request', async () => {
    const q = createMockQuery([init('acceptEdits'), result]);
    queryMock.mockReturnValue(q);
    await new QueryExecutor().execute('run', { cwd: '/tmp/project', bypassPermissions: true });
    expect(q.setPermissionMode).toHaveBeenCalledExactlyOnceWith('auto');
  });

  it('logs an auto mode rejection and continues consuming the original session', async () => {
    const q = createMockQuery([init('default'), result]);
    q.setPermissionMode.mockRejectedValueOnce(new Error('auto disabled by policy'));
    queryMock.mockReturnValue(q);
    expect(await new QueryExecutor().execute('run', { cwd: '/tmp/project', permissionMode: 'full' })).toMatchObject({
      success: true, content: 'done', sessionId: 'test-session',
    });
    expect(queryMock).toHaveBeenCalledOnce();
    expect(warnMock).toHaveBeenCalledTimes(2);
    expect(warnMock).toHaveBeenLastCalledWith(expect.any(String), {
      requestedMode: 'bypassPermissions', actualMode: 'default', targetMode: 'auto', error: 'auto disabled by policy',
    });
  });
});

it.each(['claude', 'claude-sdk'] as const)('auto-approves manager MCP tools without restricting other tools through %s', async (providerType) => {
  const structured = { message: 'reply', summary: null };
  queryMock.mockReset().mockReturnValue(createMockQuery([{ type: 'result', subtype: 'success', structured_output: structured }]));
  const executor = createManagerTurnExecutor('/tmp/project', {
    ctx: { providerType, provider: new ClaudeProvider(), lang: 'en', model: undefined,
      mcpServers: { [TAKT_MANAGER_MCP_SERVER_NAME]: { type: 'http', url: 'http://127.0.0.1:12345/mcp' },
        external: { command: 'external-server' } } },
    strategy: { systemPrompt: 'manager' },
  });
  expect(await executor.execute({ prompt: 'run', sessionId: undefined, abortSignal: new AbortController().signal,
    assignment: undefined })).toMatchObject(structured);
  const sdk = queryMock.mock.calls[0]![0].options;
  expect(sdk.allowedTools).toEqual([
    ...TAKT_MCP_MANAGER_TOOL_NAMES, 'takt_pause_goal', 'takt_resume_goal', 'takt_abort_goal',
  ].map((name) => `mcp__${TAKT_MANAGER_MCP_SERVER_NAME}__${name}`));
  expect(sdk.tools).toBeUndefined();
  expect(sdk.mcpServers).toHaveProperty('external');
  expect(sdk.permissionMode).toBe('bypassPermissions');
});

describe('strict manager tool restrictions', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it.each(['strictToolAllowlist', 'mcpOnlySideEffects'] as const)('transfers %s from the provider to the SDK and rejects other tools', async (restriction) => {
    const structured = { message: 'question', summary: null };
    queryMock.mockReturnValue(createMockQuery([{ type: 'result', subtype: 'success', result: 'done', structured_output: structured }]));
    const serverName = 'takt-mgr_session';
    const tools = ['Read', ...['takt_create_goal', 'takt_list_goals', 'takt_get_goal', 'takt_list_tasks', 'takt_get_run'].map((name) => `mcp__${serverName}__${name}`)];
    const agent = new ClaudeProvider().setup({ name: 'manager', systemPrompt: 'manager' });
    const response = await agent.call('consult', {
      cwd: '/tmp/project', permissionMode: 'readonly', [restriction]: tools,
      allowedTools: tools, mcpServers: { [serverName]: { command: 'node', args: ['mcp.js'] } },
      outputSchema: { type: 'object' },
    });
    expect(response.structuredOutput).toEqual(structured);
    const sdk = queryMock.mock.calls[0]![0].options;
    expect(sdk).toMatchObject({ tools: ['Read'], allowedTools: tools, settingSources: [], skills: [], plugins: [], agents: {}, strictMcpConfig: true, sandbox: { enabled: true, allowUnsandboxedCommands: false } });
    expect(sdk.mcpServers).toEqual({ [serverName]: { command: 'node', args: ['mcp.js'] } });
    if (restriction === 'mcpOnlySideEffects') expect(sdk).not.toHaveProperty('canUseTool');
    for (const tool of [...tools, 'StructuredOutput', 'Bash', 'Edit', 'WebFetch', 'WebSearch', `mcp__${serverName}__takt_enqueue_task`, 'Task']) {
      const allowed = tools.includes(tool) || tool === 'StructuredOutput';
      if (restriction === 'strictToolAllowlist') {
        expect(await sdk.canUseTool(tool, {})).toMatchObject({ behavior: allowed ? 'allow' : 'deny' });
      }
      const hook = sdk.hooks.PreToolUse.find(({ matcher }: { matcher?: string }) => matcher === undefined)?.hooks[0];
      expect(hook).toBeTypeOf('function');
      expect(await hook({ tool_name: tool })).toMatchObject({ hookSpecificOutput: { permissionDecision: allowed ? 'allow' : 'deny' } });
    }
  });

  it('omits an interactive permission callback in manager mode while preserving it in normal execution', () => {
    const handler = vi.fn();
    const options = { cwd: '/tmp/project', permissionMode: 'readonly' as const, allowedTools: ['Read'], onPermissionRequest: handler };
    expect(buildSdkOptions({ ...options, mcpOnlySideEffects: ['Read'] })).not.toHaveProperty('canUseTool');
    expect(buildSdkOptions(options).canUseTool).toBeTypeOf('function');
    expect(handler).not.toHaveBeenCalled();
  });

  it('does not allow a native output collector when no output schema was requested', async () => {
    const sdk = buildSdkOptions({ cwd: '/tmp/project', permissionMode: 'readonly', mcpOnlySideEffects: ['Read'] });
    const hook = sdk.hooks?.PreToolUse?.find(({ matcher }) => matcher === undefined)?.hooks[0];
    expect(hook).toBeDefined();
    const result = await hook!({ tool_name: 'StructuredOutput' } as HookInput, undefined, { signal: new AbortController().signal });
    expect(result).toMatchObject({ hookSpecificOutput: { permissionDecision: 'deny' } });
  });

  it.each([
    { permissionMode: 'edit' as const, strictToolAllowlist: ['Read'] },
    { permissionMode: 'readonly' as const, strictToolAllowlist: ['Bash'] },
    { permissionMode: 'readonly' as const, strictToolAllowlist: ['mcp__takt__*'] },
    { permissionMode: 'readonly' as const, strictToolAllowlist: ['mcp__takt__mgr__get_run'] },
    { permissionMode: 'readonly' as const, strictToolAllowlist: ['mcp__takt__get__run'] },
    { permissionMode: 'readonly' as const, strictToolAllowlist: ['mcp__takt___get_run'] },
    { permissionMode: 'readonly' as const, strictToolAllowlist: ['Read'], bypassPermissions: true },
  ])('rejects invalid strict tool controls before SDK invocation: %j', (options) => {
    expect(() => buildSdkOptions({ cwd: '/tmp/project', ...options })).toThrow('Strict tool');
    expect(queryMock).not.toHaveBeenCalled();
  });
});

const RATE_LIMIT_MESSAGE = 'Rate limit exceeded. Please try again later.';
const EXIT_CODE_MESSAGE = 'Claude Code process exited with code 1';

it('keeps a caller-owned conversation resume failure to one SDK attempt through the provider adapter', async () => {
  queryMock.mockReset().mockReturnValue(createMockQuery([], new Error(EXIT_CODE_MESSAGE)));
  const result = await new ClaudeProvider().setup({ name: 'manager', systemPrompt: 'manager' }).call('private conversation', {
    cwd: '/tmp/project', sessionId: 'saved-session', callerManagedSession: true,
  });
  expect(result.status).toBe('error');
  expect(queryMock).toHaveBeenCalledOnce();
  expect(queryMock.mock.calls[0]![0].options.resume).toBe('saved-session');
  expect(result.failureCategory).toBeUndefined();
});

it.each([false, true].flatMap((custom) => [false, true].map((throws) => ({ custom, throws }))))('propagates a rejected resume through the Claude provider (custom: $custom, exception: $throws)', async ({ custom, throws }) => {
  const sessionId = '00000000-0000-4000-8000-000000000099';
  const error = `No conversation found with session ID: ${sessionId}`;
  queryMock.mockReset().mockReturnValue(createMockQuery([
    { type: 'result', subtype: 'error_during_execution', is_error: true, session_id: sessionId, errors: [error] },
  ], throws ? new Error(`Claude Code returned an error result: ${error}`) : undefined));
  const response = await new ClaudeProvider().setup({ name: 'manager', ...(custom ? { systemPrompt: 'manager' } : {}) }).call('continue', {
    cwd: '/tmp/project', sessionId, callerManagedSession: true,
  });
  expect(response).toMatchObject({ status: 'error', failureCategory: 'session_continuation_unsupported' });
  expect(queryMock).toHaveBeenCalledOnce();
});

it.each(['authentication failed', 'network unavailable', 'No conversation found with session ID: another-session'])('does not classify an unrelated SDK failure: %s', async (error) => {
  queryMock.mockReset().mockReturnValue(createMockQuery([
    { type: 'result', subtype: 'error_during_execution', is_error: true, errors: [error] },
  ]));
  const response = await new QueryExecutor().execute('continue', { cwd: '/tmp/project', sessionId: 'saved-session', callerManagedSession: true });
  expect(response.success).toBe(false);
  expect(response).not.toHaveProperty('failureCategory', 'session_continuation_unsupported');
  expect(queryMock).toHaveBeenCalledOnce();
});

it.each([false, true])('recovers through the real Claude adapter only before tool execution (tools: %s)', async (tools) => {
  const sessionId = '00000000-0000-4000-8000-000000000099';
  const error = `No conversation found with session ID: ${sessionId}`;
  queryMock.mockReset().mockReturnValueOnce(createMockQuery([
    ...(tools ? [{ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'tool', name: 'Read', input: {} }] } }] : []),
    { type: 'result', subtype: 'error_during_execution', is_error: true, session_id: sessionId, errors: [error] },
  ], new Error(`Claude Code returned an error result: ${error}`)));
  const invalidateSession = vi.fn(async () => {});
  if (!tools) queryMock.mockImplementationOnce(({ prompt, options }) => {
    expect(invalidateSession).toHaveBeenCalledOnce();
    expect(options.resume).toBeUndefined();
    expect(prompt).toContain('pending revision 4; current goals');
    return createMockQuery([{ type: 'result', subtype: 'success', structured_output: { message: 'fresh reply', summary: null }, session_id: 'fresh-session' }]);
  });
  const executor = createManagerTurnExecutor('/tmp/project', {
    ctx: { providerType: 'claude', provider: new ClaudeProvider(), lang: 'en', model: undefined },
    strategy: { systemPrompt: 'manager' },
  });
  const result = executor.execute({ prompt: 'continue', sessionId, abortSignal: new AbortController().signal,
    assignment: { kind: 'repository', repositoryDirectory: '/tmp/project' },
    recovery: { context: 'pending revision 4; current goals', invalidateSession } });
  if (tools) await expect(result).rejects.toMatchObject({ failureCategory: 'session_continuation_unsupported' });
  else expect(await result).toMatchObject({ message: 'fresh reply', sessionId: 'fresh-session' });
  expect(invalidateSession).toHaveBeenCalledOnce();
  expect(queryMock).toHaveBeenCalledTimes(tools ? 1 : 2);
});

it('does not classify successful assistant content as a rejected Claude session', async () => {
  const sessionId = '00000000-0000-4000-8000-000000000099';
  queryMock.mockReset().mockReturnValue(createMockQuery([{ type: 'result', subtype: 'success',
    result: `No conversation found with session ID: ${sessionId}`, structured_output: { message: 'session_continuation_unsupported', summary: null } }]));
  const response = await new ClaudeProvider().setup({ name: 'manager' }).call('continue', { cwd: '/tmp/project', sessionId, callerManagedSession: true });
  expect(response.status).toBe('done');
  expect(response.failureCategory).toBeUndefined();
  expect(queryMock).toHaveBeenCalledOnce();
});

it('classifies the exact resume diagnostic on SDK stderr before any result arrives', async () => {
  const sessionId = '00000000-0000-4000-8000-000000000099';
  queryMock.mockReset().mockImplementation(({ options }) => {
    options.stderr(`No conversation found with session ID: ${sessionId}\n`);
    return createMockQuery([], new Error(EXIT_CODE_MESSAGE));
  });
  const response = await new QueryExecutor().execute('continue', { cwd: '/tmp/project', sessionId, callerManagedSession: true });
  expect(response).toMatchObject({ success: false, failureCategory: 'session_continuation_unsupported' });
  expect(queryMock).toHaveBeenCalledOnce();
});

type RateLimitStatus = 'allowed' | 'allowed_warning' | 'rejected';

function createMockQuery(
  messages: Array<Record<string, unknown>>,
  error?: Error,
) {
  return {
    interrupt: vi.fn(async () => {}),
    setPermissionMode: vi.fn(async (_mode: SDKSystemMessage['permissionMode']) => {}),
    async *[Symbol.asyncIterator](): AsyncGenerator<Record<string, unknown>, void, unknown> {
      for (const message of messages) {
        yield message;
      }

      if (error) {
        throw error;
      }
    },
  };
}

function createMockQueryThatFailsAfterFirstMessage(
  firstMessage: Record<string, unknown>,
  precedingMessages: Array<Record<string, unknown>> = [],
) {
  const state = { afterMarkerPulled: false };
  return {
    state,
    interrupt: vi.fn(async () => {}),
    async *[Symbol.asyncIterator](): AsyncGenerator<Record<string, unknown>, void, unknown> {
      for (const message of precedingMessages) {
        yield message;
      }
      yield firstMessage;
      state.afterMarkerPulled = true;
      throw new Error('stream should stop after rate limit detection');
    },
  };
}

function createInterruptibleQuery() {
  let interrupted = false;
  interruptMock.mockImplementation(async () => {
    interrupted = true;
  });

  return {
    interrupt: interruptMock,
    async *[Symbol.asyncIterator](): AsyncGenerator<never, void, unknown> {
      while (!interrupted) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      throw new AbortErrorMock('aborted');
    },
  };
}

function createAssistantRateLimitMessage(): Record<string, unknown> {
  return {
    type: 'assistant',
    message: { content: [] },
    error: 'rate_limit',
    uuid: 'assistant-rate-limit',
    session_id: 'session-rate-limit',
    parent_tool_use_id: null,
  };
}

function createAssistantTextMessage(text: string): Record<string, unknown> {
  return {
    type: 'assistant',
    message: {
      content: [{ type: 'text', text }],
    },
    session_id: 'session-rate-limit',
  };
}

function createRateLimitEventMessage(
  rateLimitInfo: {
    status: RateLimitStatus;
    overageStatus?: RateLimitStatus;
  },
): Record<string, unknown> {
  return {
    type: 'rate_limit_event',
    rate_limit_info: {
      status: rateLimitInfo.status,
      rateLimitType: 'five_hour',
      overageStatus: rateLimitInfo.overageStatus ?? rateLimitInfo.status,
      overageDisabledReason: 'out_of_credits',
      resetsAt: 1775059200,
      overageResetsAt: 1775059200,
      isUsingOverage: false,
    },
    uuid: 'rate-limit-event',
    session_id: 'session-rate-limit',
  };
}

function createResultMessage(
  overrides: Record<string, unknown>,
): Record<string, unknown> {
  return {
    type: 'result',
    subtype: 'success',
    result: 'done',
    ...overrides,
  };
}

describe('SdkOconsBuddur ü outputFormat conversion', () => {
  it('does not restore original servers after the prepared MCP set has excluded every server', () => {
    const sdkOptions = buildSdkOptions({
      cwd: '/tmp',
      mcpServers: { datadog: {
        type: 'http', url: 'https://example.com/mcp',
        headers: { Authorization: 'Bearer ${env:MCP_HEADER_ACCESS}' },
      } },
      preparedMcp: { dispose: async () => {}, sdkOptions: { mcpServers: {}, strictMcpConfig: true } },
    });

    expect(sdkOptions.strictMcpConfig).toBe(true);
    expect(Object.keys(sdkOptions.mcpServers ?? {})).toEqual([]);
  });

  it('Effort directly reflects SDK options', () => {
    const sdkOptions = buildSdkOptions({ cwd: '/tmp', effort: 'medium' });

    expect(sdkOptions.effort).toBe('medium');
  });

  it('Passs the effort string as defined by the interpreter to SDK options', () => {
    const sdkOptions = buildSdkOptions({ cwd: '/tmp', effort: 'provider-defined' });

    expect(sdkOptions.effort).toBe('provider-defined');
  });

  it('outputSchema converted to outputFormat', () => {
    const schema = { type: 'object', properties: { step: { type: 'integer' } } };
    const sdkOptions = buildSdkOptions({ cwd: '/tmp', outputSchema: schema });

    expect(sdkOptions.outputFormat).toEqual({
      type: 'json_schema',
      schema,
    });
  });

  it('If outputSchema is not set, outputFormat is not included', () => {
    const sdkOptions = buildSdkOptions({ cwd: '/tmp' });
    expect(sdkOptions).not.toHaveProperty('outputFormat');
  });

  it('Add the current Node. js running directory to the beginning of PATH', () => {
    const originalPath = process.env.PATH;
    try {
      process.env.PATH = ['/usr/bin', '/bin'].join(delimiter);

      const sdkOptions = buildSdkOptions({
        cwd: '/tmp',
        pathToClaudeCodeExecutable: '/tmp/test-bin/claude',
      });

      const pathEntries = sdkOptions.env?.PATH?.split(delimiter) ?? [];
      expect(pathEntries[0]).toBe(dirname(process.execPath));
      expect(pathEntries).toContain('/usr/bin');
      expect(pathEntries).toContain(dirname(process.execPath));
    } finally {
      process.env.PATH = originalPath;
    }
  });

  it('Env with analytic APlI key', () => {
    const sdkOptions = buildSdkOptions({
      cwd: '/tmp',
      anthropicApiKey: 'test-key',
    });

    expect(sdkOptions.env?.ANTHROPIC_API_KEY).toBe('test-key');
  });

  it('Put baseUrl as ANTHOPIC_BASE_URL into SDK env and give it priority over ambient env', () => {
    const originalBaseUrl = process.env.ANTHROPIC_BASE_URL;
    try {
      process.env.ANTHROPIC_BASE_URL = 'http://ambient.example.test';
      const spawnOptions = {
        cwd: '/tmp',
        baseUrl: 'http://127.0.0.1:8787',
      } as unknown as ClaudeSpawnOptions;

      const sdkOptions = buildSdkOptions(spawnOptions);

      expect(sdkOptions.env?.ANTHROPIC_BASE_URL).toBe('http://127.0.0.1:8787');
    } finally {
      if (originalBaseUrl === undefined) {
        delete process.env.ANTHROPIC_BASE_URL;
      } else {
        process.env.ANTHROPIC_BASE_URL = originalBaseUrl;
      }
    }
  });
});

describe('QueryExecutor — structuredOutput Extraction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('The result message’s modified_output (snake_case)', async () => {
    queryMock.mockReturnValue(createMockQuery([
      { type: 'result', subtype: 'success', result: 'done', structured_output: { step: 2 } },
    ]));

    const executor = new QueryExecutor();
    const result = await executor.execute('test', { cwd: '/tmp' });

    expect(result.success).toBe(true);
    expect(result.structuredOutput).toEqual({ step: 2 });
  });

  it('result Messages structuredOutput (camelCase) Extract', async () => {
    queryMock.mockReturnValue(createMockQuery([
      { type: 'result', subtype: 'success', result: 'done', structuredOutput: { step: 3 } },
    ]));

    const executor = new QueryExecutor();
    const result = await executor.execute('test', { cwd: '/tmp' });

    expect(result.structuredOutput).toEqual({ step: 3 });
  });

  it('structured_output  snake_case Preferred (snake_case  camelCase If both are)', async () => {
    queryMock.mockReturnValue(createMockQuery([
      {
        type: 'result',
        subtype: 'success',
        result: 'done',
        structured_output: { step: 1 },
        structuredOutput: { step: 9 },
      },
    ]));

    const executor = new QueryExecutor();
    const result = await executor.execute('test', { cwd: '/tmp' });

    expect(result.structuredOutput).toEqual({ step: 1 });
  });

  it('structuredOutput If not undefined', async () => {
    queryMock.mockReturnValue(createMockQuery([
      { type: 'result', subtype: 'success', result: 'plain text' },
    ]));

    const executor = new QueryExecutor();
    const result = await executor.execute('test', { cwd: '/tmp' });

    expect(result.structuredOutput).toBeUndefined();
  });

  it('Note that this is not the case', async () => {
    queryMock.mockReturnValue(createMockQuery([
      { type: 'result', subtype: 'success', result: 'done', structured_output: [1, 2, 3] },
    ]));

    const executor = new QueryExecutor();
    const result = await executor.execute('test', { cwd: '/tmp' });

    expect(result.structuredOutput).toBeUndefined();
  });

  it('Ignore when empty_output is empty', async () => {
    queryMock.mockReturnValue(createMockQuery([
      { type: 'result', subtype: 'success', result: 'done', structured_output: null },
    ]));

    const executor = new QueryExecutor();
    const result = await executor.execute('test', { cwd: '/tmp' });

    expect(result.structuredOutput).toBeUndefined();
  });

  it('Get an assistant text and prepared_output at once', async () => {
    queryMock.mockReturnValue(createMockQuery([
      {
        type: 'assistant',
        message: { content: [{ type: 'text', text: 'thinking...' }] },
      },
      {
        type: 'result',
        subtype: 'success',
        result: 'final text',
        structured_output: { step: 1, reason: 'approved' },
      },
    ]));

    const executor = new QueryExecutor();
    const result = await executor.execute('test', { cwd: '/tmp' });

    expect(result.success).toBe(true);
    expect(result.content).toBe('final text');
    expect(result.structuredOutput).toEqual({ step: 1, reason: 'approved' });
  });

  it('The text just before the final output tool fullContent and keep track of stream events', async () => {
    const draft = 'Not displaying answers B';
    const structuredOutput = { message: 'Confirmed Answer C', summary: null };
    queryMock.mockReturnValue(createMockQuery([
      { type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: draft } } },
      { type: 'assistant', message: { content: [
        { type: 'text', text: draft },
        { type: 'tool_use', id: 'final', name: 'StructuredOutput', input: structuredOutput },
      ] } },
      { type: 'result', subtype: 'success', result: structuredOutput.message, structured_output: structuredOutput },
    ]));
    const onStream = vi.fn();

    const result = await new QueryExecutor().execute('test', { cwd: '/tmp', onStream });

    expect(result).toMatchObject({ success: true, fullContent: draft, content: structuredOutput.message, structuredOutput });
    expect(onStream.mock.calls.map(([event]) => event).filter((event) => event.type === 'text' || event.type === 'tool_use')).toEqual([
      { type: 'text', data: { text: draft } },
      { type: 'tool_use', data: { id: 'final', tool: 'StructuredOutput', input: structuredOutput } },
    ]);
  });

  it('If the success result is empty, then the last message will be accepted instead of the previous statement containing the progress note', async () => {
    queryMock.mockReturnValue(createMockQuery([
      { type: 'assistant', message: { content: [{ type: 'text', text: 'Checked input.ts. Remaining: answer.' }] } },
      { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'read-1', name: 'Read', input: { file_path: 'a.ts' } }] } },
      { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'read-1', content: 'ok' }] } },
      { type: 'assistant', message: { content: [{ type: 'text', text: '{"step": 1}' }] } },
      { type: 'result', subtype: 'success', result: '', structured_output: { step: 1 } },
    ]));

    const result = await new QueryExecutor().execute('test', { cwd: '/tmp' });

    expect(result).toMatchObject({ success: true, content: '{"step": 1}', structuredOutput: { step: 1 } });
  });

  it('If the success result is empty and there is no text after the tool call, leave the progress note before the tool empty instead', async () => {
    queryMock.mockReturnValue(createMockQuery([
      { type: 'assistant', message: { content: [{ type: 'text', text: 'Progress note: editing retry.ts.' }] } },
      { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'edit-1', name: 'Edit', input: { file_path: 'retry.ts' } }] } },
      { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'edit-1', content: 'ok' }] } },
      { type: 'result', subtype: 'success', result: '' },
    ]));

    const result = await new QueryExecutor().execute('test', { cwd: '/tmp' });

    expect(result).toMatchObject({ success: true, content: '' });
  });

  it('result Messages usage  providerUsage Extract as', async () => {
    queryMock.mockReturnValue(createMockQuery([
      {
        type: 'result',
        subtype: 'success',
        result: 'done',
        usage: {
          input_tokens: 12,
          output_tokens: 34,
          cache_creation_input_tokens: 5,
          cache_read_input_tokens: 7,
        },
      },
    ]));

    const executor = new QueryExecutor();
    const result = await executor.execute('test', { cwd: '/tmp' });
    const providerUsage = result.providerUsage;

    expect(providerUsage).toEqual({
      inputTokens: 12,
      outputTokens: 34,
      totalTokens: 46,
      cachedInputTokens: 12,
      cacheCreationInputTokens: 5,
      cacheReadInputTokens: 7,
      usageMissing: false,
    });
  });

  it('usage If there is no usageMissing=true  reason return', async () => {
    queryMock.mockReturnValue(createMockQuery([
      { type: 'result', subtype: 'success', result: 'done' },
    ]));

    const executor = new QueryExecutor();
    const result = await executor.execute('test', { cwd: '/tmp' });
    const providerUsage = result.providerUsage;

    expect(providerUsage).toMatchObject({
      usageMissing: true,
      reason: 'usage_not_available',
    });
  });

  it('If message must be empty, return message_tokens_msing', async () => {
    queryMock.mockReturnValue(createMockQuery([
      {
        type: 'result',
        subtype: 'success',
        result: 'done',
        usage: {
          input_tokens: 12,
        },
      },
    ]));

    const executor = new QueryExecutor();
    const result = await executor.execute('test', { cwd: '/tmp' });

    expect(result.providerUsage).toEqual({
      usageMissing: true,
      reason: 'usage_tokens_missing',
    });
  });
});

describe('QueryExecutor abortSignal wiring', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queryMock.mockReset().mockImplementation(() => createInterruptibleQuery());
  });

  it('We’re not going to do anything about it', async () => {
    const controller = new AbortController();
    const siblingController = new AbortController();
    let finishSibling!: () => void;
    const siblingGate = new Promise<void>((resolve) => { finishSibling = resolve; });
    const target = createInterruptibleQuery();
    const sibling = {
      interrupt: vi.fn(async () => {}),
      async *[Symbol.asyncIterator](): AsyncGenerator<Record<string, unknown>, void, unknown> {
        await siblingGate;
        yield { type: 'result', subtype: 'success', result: 'sibling completed' };
      },
    };
    queryMock.mockReturnValueOnce(target).mockReturnValueOnce(sibling);
    const activeBefore = getActiveQueryCount();
    const executor = new QueryExecutor();
    const execution = executor.execute('target', { cwd: '/tmp/project', abortSignal: controller.signal });
    const siblingExecution = executor.execute('sibling', { cwd: '/tmp/project', abortSignal: siblingController.signal });
    try {
      await vi.waitFor(() => expect(getActiveQueryCount()).toBe(activeBefore + 2));
      controller.abort();
      expect((await execution).interrupted).toBe(true);
      expect(target.interrupt).toHaveBeenCalledOnce();
      expect(sibling.interrupt).not.toHaveBeenCalled();
      expect(siblingController.signal.aborted).toBe(false);
      finishSibling();
      expect(await siblingExecution).toMatchObject({ success: true, content: 'sibling completed' });
      expect(getActiveQueryCount()).toBe(activeBefore);
    } finally {
      controller.abort();
      finishSibling();
      await Promise.allSettled([execution, siblingExecution]);
    }
  });

  it('abortSignal When fire query.interrupt() Contact Us', async () => {
    const controller = new AbortController();
    const executor = new QueryExecutor();

    const promise = executor.execute('test', {
      cwd: '/tmp/project',
      abortSignal: controller.signal,
    });

    await new Promise((resolve) => setTimeout(resolve, 20));
    controller.abort();

    const result = await promise;

    expect(interruptMock).toHaveBeenCalledTimes(1);
    expect(result.interrupted).toBe(true);
  });

  it('returns interrupted without loading SDK or spawning query when signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort(new Error('turn cancelled'));
    const loadSpy = vi.spyOn(managedLoader, 'loadManagedSdk');
    const addEventListenerSpy = vi.spyOn(controller.signal, 'addEventListener');
    const onActivity = vi.fn();
    const onStream = vi.fn();
    const activeBefore = getActiveQueryCount();

    try {
      const result = await new QueryExecutor().execute('test', {
        cwd: 'project',
        abortSignal: controller.signal,
        onActivity,
        onStream,
      });

      expect(result).toEqual({
        success: false,
        content: '',
        error: 'Query interrupted',
        interrupted: true,
      });
      expect(loadSpy).not.toHaveBeenCalled();
      expect(queryMock).not.toHaveBeenCalled();
      expect(interruptMock).not.toHaveBeenCalled();
      expect(onActivity).not.toHaveBeenCalled();
      expect(onStream).not.toHaveBeenCalled();
      expect(addEventListenerSpy).not.toHaveBeenCalled();
      expect(getActiveQueryCount()).toBe(activeBefore);
    } finally {
      loadSpy.mockRestore();
      addEventListenerSpy.mockRestore();
    }
  });

  it('returns interrupted without loading SDK or spawning query when signal is already aborted and executable path is set', async () => {
    const controller = new AbortController();
    controller.abort(new Error('turn cancelled'));
    const loadSpy = vi.spyOn(managedLoader, 'loadManagedSdk');
    const addEventListenerSpy = vi.spyOn(controller.signal, 'addEventListener');
    const onActivity = vi.fn();
    const onStream = vi.fn();
    const activeBefore = getActiveQueryCount();

    try {
      const result = await new QueryExecutor().execute('test', {
        cwd: 'project',
        abortSignal: controller.signal,
        pathToClaudeCodeExecutable: 'configured-claude',
        onActivity,
        onStream,
      });

      expect(result).toEqual({
        success: false,
        content: '',
        error: 'Query interrupted',
        interrupted: true,
      });
      expect(loadSpy).not.toHaveBeenCalled();
      expect(queryMock).not.toHaveBeenCalled();
      expect(interruptMock).not.toHaveBeenCalled();
      expect(onActivity).not.toHaveBeenCalled();
      expect(onStream).not.toHaveBeenCalled();
      expect(addEventListenerSpy).not.toHaveBeenCalled();
      expect(getActiveQueryCount()).toBe(activeBefore);
    } finally {
      loadSpy.mockRestore();
      addEventListenerSpy.mockRestore();
    }
  });

  it('returns interrupted without spawning query when signal aborts while loadManagedSdk resolves', async () => {
    const loaded = await managedLoader.loadManagedSdk('claude-sdk');
    let resolveLoad!: (value: typeof loaded) => void;
    const loadGate = new Promise<typeof loaded>((resolve) => {
      resolveLoad = resolve;
    });
    const loadSpy = vi.spyOn(managedLoader, 'loadManagedSdk')
      .mockReturnValueOnce(loadGate as ReturnType<typeof managedLoader.loadManagedSdk>);
    const controller = new AbortController();
    const addEventListenerSpy = vi.spyOn(controller.signal, 'addEventListener');
    const onActivity = vi.fn();
    const onStream = vi.fn();
    const activeBefore = getActiveQueryCount();

    try {
      const execution = new QueryExecutor().execute('test', {
        cwd: 'project',
        abortSignal: controller.signal,
        onActivity,
        onStream,
      });

      expect(loadSpy).toHaveBeenCalledExactlyOnceWith('claude-sdk');
      controller.abort(new Error('turn cancelled during load'));
      resolveLoad({ ...loaded, cliPath: 'managed-claude' } as typeof loaded);

      const result = await execution;
      expect(result).toEqual({
        success: false,
        content: '',
        error: 'Query interrupted',
        interrupted: true,
      });
      expect(queryMock).not.toHaveBeenCalled();
      expect(interruptMock).not.toHaveBeenCalled();
      expect(onActivity).not.toHaveBeenCalled();
      expect(onStream).not.toHaveBeenCalled();
      expect(addEventListenerSpy).not.toHaveBeenCalled();
      expect(getActiveQueryCount()).toBe(activeBefore);
    } finally {
      loadSpy.mockRestore();
      addEventListenerSpy.mockRestore();
    }
  });

  it('returns interrupted instead of load error when signal aborts while loadManagedSdk rejects', async () => {
    let rejectLoad!: (error: unknown) => void;
    const loadGate = new Promise<never>((_resolve, reject) => {
      rejectLoad = reject;
    });
    const loadSpy = vi.spyOn(managedLoader, 'loadManagedSdk').mockReturnValueOnce(loadGate);
    const controller = new AbortController();
    const onActivity = vi.fn();
    const onStream = vi.fn();
    const activeBefore = getActiveQueryCount();

    try {
      const execution = new QueryExecutor().execute('test', {
        cwd: 'project',
        abortSignal: controller.signal,
        onActivity,
        onStream,
      });

      expect(loadSpy).toHaveBeenCalledExactlyOnceWith('claude-sdk');
      controller.abort(new Error('turn cancelled during load'));
      rejectLoad(new Error('not installed'));

      const result = await execution;
      expect(result).toEqual({
        success: false,
        content: '',
        error: 'Query interrupted',
        interrupted: true,
      });
      expect(queryMock).not.toHaveBeenCalled();
      expect(interruptMock).not.toHaveBeenCalled();
      expect(onActivity).not.toHaveBeenCalled();
      expect(onStream).not.toHaveBeenCalled();
      expect(getActiveQueryCount()).toBe(activeBefore);
    } finally {
      loadSpy.mockRestore();
    }
  });

  it('returns interrupted without spawning query when signal aborts synchronously in onActivity', async () => {
    const controller = new AbortController();
    const addEventListenerSpy = vi.spyOn(controller.signal, 'addEventListener');
    const onActivity = vi.fn(() => {
      controller.abort(new Error('turn cancelled in onActivity'));
    });
    const onStream = vi.fn();
    const activeBefore = getActiveQueryCount();

    try {
      const result = await new QueryExecutor().execute('test', {
        cwd: 'project',
        abortSignal: controller.signal,
        bypassPermissions: true,
        onActivity,
        onStream,
      });

      expect(result).toEqual({
        success: false,
        content: '',
        error: 'Query interrupted',
        interrupted: true,
      });
      expect(onActivity).toHaveBeenCalledExactlyOnceWith({ kind: 'attempt_started' });
      expect(queryMock).not.toHaveBeenCalled();
      expect(interruptMock).not.toHaveBeenCalled();
      expect(onStream).not.toHaveBeenCalled();
      expect(addEventListenerSpy).not.toHaveBeenCalled();
      expect(getActiveQueryCount()).toBe(activeBefore);
    } finally {
      addEventListenerSpy.mockRestore();
    }
  });

  it('does not spawn a retry query when signal aborts before session resume fallback', async () => {
    const controller = new AbortController();
    const onActivity = vi.fn();
    const firstAttemptIterator: AsyncIterator<Record<string, unknown>> = {
      next: vi.fn(async () => {
        throw new Error(EXIT_CODE_MESSAGE);
      }),
      return: vi.fn(async (): Promise<IteratorResult<Record<string, unknown>>> => {
        controller.abort(new Error('turn cancelled before resume fallback'));
        return { done: true, value: undefined };
      }),
    };
    const firstAttemptQuery = {
      interrupt: vi.fn(async () => {}),
      [Symbol.asyncIterator]: () => firstAttemptIterator,
    };
    queryMock
      .mockReturnValueOnce(firstAttemptQuery)
      .mockReturnValueOnce(createMockQuery([createResultMessage({ result: 'unexpected retry' })]));
    const activeBefore = getActiveQueryCount();

    const result = await new QueryExecutor().execute('test', {
      cwd: 'project',
      sessionId: 'resume-session-1',
      abortSignal: controller.signal,
      onActivity,
    });

    expect(result).toEqual({
      success: false,
      content: '',
      error: 'Query interrupted',
      interrupted: true,
    });
    expect(queryMock).toHaveBeenCalledTimes(1);
    expect((queryMock.mock.calls[0]?.[0] as { options?: { resume?: string } }).options?.resume).toBe('resume-session-1');
    expect(onActivity).toHaveBeenCalledExactlyOnceWith({ kind: 'attempt_started' });
    expect(getActiveQueryCount()).toBe(activeBefore);
  });

  it('does not spawn a retry query when signal aborts right as rate limit retry delay settles', async () => {
    vi.useFakeTimers();
    try {
      const controller = new AbortController();
      const onActivity = vi.fn();
      queryMock
        .mockReturnValueOnce(createMockQuery([], new Error('HTTP 429: Too Many Requests')))
        .mockReturnValueOnce(createMockQuery([createResultMessage({ result: 'unexpected retry' })]));
      const activeBefore = getActiveQueryCount();

      const pending = new QueryExecutor().execute('test', {
        cwd: 'project',
        abortSignal: controller.signal,
        onActivity,
      });

      await vi.advanceTimersByTimeAsync(500);
      expect(queryMock).toHaveBeenCalledTimes(1);

      setTimeout(() => {
        controller.abort(new Error('turn cancelled after retry delay'));
      }, 500);
      vi.advanceTimersByTime(500);

      const result = await pending;
      expect(result).toEqual({
        success: false,
        content: '',
        error: 'Query interrupted',
        interrupted: true,
      });
      expect(queryMock).toHaveBeenCalledTimes(1);
      expect(onActivity).toHaveBeenCalledExactlyOnceWith({ kind: 'attempt_started' });
      expect(getActiveQueryCount()).toBe(activeBefore);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    { label: 'unspecified', configured: undefined, expectedCliPath: 'managed-claude' },
    { label: 'explicit', configured: 'configured-claude', expectedCliPath: 'configured-claude' },
  ])('executes query and detaches abort listener after completion when not aborted (pathToClaudeCodeExecutable: $label)', async ({ configured, expectedCliPath }) => {
    const loaded = await managedLoader.loadManagedSdk('claude-sdk');
    const loadSpy = vi.spyOn(managedLoader, 'loadManagedSdk')
      .mockResolvedValueOnce({ ...loaded, cliPath: 'managed-claude' } as typeof loaded);
    const mockQuery = createMockQuery([createResultMessage({ result: 'done' })]);
    queryMock.mockReturnValueOnce(mockQuery);
    const controller = new AbortController();
    const onActivity = vi.fn();
    const activeBefore = getActiveQueryCount();

    try {
      const result = await new QueryExecutor().execute('test', {
        cwd: 'project',
        abortSignal: controller.signal,
        pathToClaudeCodeExecutable: configured,
        onActivity,
      });

      expect(loadSpy).toHaveBeenCalledExactlyOnceWith('claude-sdk');
      expect(onActivity).toHaveBeenCalledExactlyOnceWith({ kind: 'attempt_started' });
      expect(queryMock).toHaveBeenCalledTimes(1);
      expect((queryMock.mock.calls[0]?.[0] as { options: Options }).options.pathToClaudeCodeExecutable).toBe(expectedCliPath);
      expect(result).toMatchObject({ success: true, content: 'done' });
      expect(getActiveQueryCount()).toBe(activeBefore);

      controller.abort(new Error('abort after completion'));
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(mockQuery.interrupt).not.toHaveBeenCalled();
    } finally {
      loadSpy.mockRestore();
    }
  });

  it('We’re going to go through all of those', async () => {
    const controller = new AbortController();
    let resolveInterrupt!: () => void;
    let resolveReturn!: () => void;
    const interruptGate = new Promise<void>((resolve) => {
      resolveInterrupt = resolve;
    });
    const returnGate = new Promise<void>((resolve) => {
      resolveReturn = resolve;
    });
    let iteratorReturnStarted = false;
    const iterator: AsyncIterator<Record<string, unknown>> = {
      next: vi.fn(() => new Promise<IteratorResult<Record<string, unknown>>>(() => {})),
      return: vi.fn(async (): Promise<IteratorResult<Record<string, unknown>>> => {
        iteratorReturnStarted = true;
        await returnGate;
        return { done: true, value: undefined };
      }),
    };
    const query = {
      interrupt: vi.fn(async () => {
        await interruptGate;
      }),
      [Symbol.asyncIterator]: () => iterator,
    };
    queryMock.mockReturnValue(query);
    const activeBefore = getActiveQueryCount();
    const executor = new QueryExecutor();
    const execution = executor.execute('test', {
      cwd: '/tmp/project',
      abortSignal: controller.signal,
    });

    await vi.waitFor(() => expect(getActiveQueryCount()).toBe(activeBefore + 1));
    controller.abort();
    await vi.waitFor(() => {
      expect(query.interrupt).toHaveBeenCalledTimes(1);
      expect(iteratorReturnStarted).toBe(true);
    });
    expect(getActiveQueryCount()).toBe(activeBefore + 1);

    let settled = false;
    void execution.finally(() => {
      settled = true;
    });
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(settled).toBe(false);

    resolveInterrupt();
    resolveReturn();
    const result = await execution;

    expect(result.interrupted).toBe(true);
    expect(getActiveQueryCount()).toBe(activeBefore);
  });

  it('If SDK closeup hangs, free the query in finite time', async () => {
    vi.useFakeTimers();
    try {
      const controller = new AbortController();
      const iterator: AsyncIterator<Record<string, unknown>> = {
        next: vi.fn(() => new Promise<IteratorResult<Record<string, unknown>>>(() => {})),
        return: vi.fn(() => new Promise<IteratorResult<Record<string, unknown>>>(() => {})),
      };
      const query = {
        interrupt: vi.fn(() => new Promise<void>(() => {})),
        [Symbol.asyncIterator]: () => iterator,
      };
      queryMock.mockReturnValue(query);
      const activeBefore = getActiveQueryCount();
      const execution = new QueryExecutor().execute('test', {
        cwd: '/tmp/project',
        abortSignal: controller.signal,
      });

      await vi.waitFor(() => expect(getActiveQueryCount()).toBe(activeBefore + 1));
      controller.abort();
      for (let attempt = 0; attempt < 10 && vi.getTimerCount() === 0; attempt += 1) {
        await Promise.resolve();
      }
      expect(query.interrupt).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(1);

      await vi.advanceTimersByTimeAsync(30_000);
      const result = await execution;

      expect(result.interrupted).toBe(true);
      expect(getActiveQueryCount()).toBe(activeBefore);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('QueryExecutor transient throttling', () => {
  beforeEach(() => {
    queryMock.mockReset();
    vi.useFakeTimers();
  });

  it.each(['result', 'exception', 'assistant'] as const)(
    'tool_use Later%s Depends 429 Same as prompt Don’t re-run', async (channel) => {
      const toolUse = {
        type: 'assistant', message: { content: [{ type: 'tool_use', id: 'tool-1', name: 'Bash', input: { command: 'touch marker' } }] },
        session_id: 'failed-session',
      };
      const failure = channel === 'result'
        ? createMockQuery([toolUse, createResultMessage({ subtype: 'error_during_execution', is_error: true, errors: ['HTTP 429: Too Many Requests'] })])
        : channel === 'exception'
          ? createMockQuery([toolUse], new Error('HTTP 429: Too Many Requests'))
          : createMockQuery([toolUse, createAssistantRateLimitMessage()]);
      queryMock.mockReturnValueOnce(failure).mockReturnValue(createMockQuery([createResultMessage({ result: 'unexpected retry' })]));

      const pending = new QueryExecutor().execute('prompt', { cwd: '/tmp/project' });
      await vi.advanceTimersByTimeAsync(1_000);
      expect(await pending).toMatchObject({ success: false, content: '', errorKind: 'rate_limit' });
      expect(queryMock).toHaveBeenCalledOnce();
    },
  );

  it('We’re going to try 429 times', async () => {
    queryMock.mockReturnValueOnce(createMockQuery([
      createAssistantTextMessage('The literal string tool_use appears here.'),
      createAssistantRateLimitMessage(),
    ])).mockReturnValueOnce(createMockQuery([createResultMessage({ result: 'final answer' })]));

    const pending = new QueryExecutor().execute('prompt', { cwd: '/tmp/project' });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await pending).toMatchObject({ success: true, content: 'final answer' });
    expect(queryMock).toHaveBeenCalledTimes(2);
  });

  it.each(['exception', 'result', 'assistant', 'rate_limit_event'] as const)(
    '%s 429 2 Retry and hold execution constraints and success results', async (channel) => {
      const makeFailure = () => {
        if (channel === 'exception') return createMockQuery([], new Error('HTTP 429: Too Many Requests'));
        if (channel === 'result') return createMockQuery([createResultMessage({
          subtype: 'error_during_execution', is_error: true, errors: ['HTTP 429: Too Many Requests'],
        })]);
        if (channel === 'assistant') return createMockQuery([createAssistantRateLimitMessage()]);
        return createMockQuery([{
          type: 'rate_limit_event', session_id: 'failed-session', uuid: 'throttled',
          rate_limit_info: { status: 'rejected' },
        }]);
      };
      queryMock.mockReturnValueOnce(makeFailure()).mockReturnValueOnce(makeFailure()).mockReturnValueOnce(
        createMockQuery([createAssistantTextMessage('final answer'), createResultMessage({
          result: 'final answer', session_id: 'final-session', structured_output: { ok: true },
        })]),
      );
      const activeBefore = getActiveQueryCount();
      const onStream = vi.fn();
      const options: ClaudeSpawnOptions = {
        cwd: '/tmp/project', model: 'sonnet', sessionId: 'original-session',
        permissionMode: 'readonly', allowedTools: ['Read'], skillsEnabled: false,
        outputSchema: { type: 'object' }, mcpServers: { test: { command: 'node', args: ['mcp.js'] } },
        onStream,
      };
      const pending = new QueryExecutor().execute('original prompt', options);
      await vi.advanceTimersByTimeAsync(999);
      expect(queryMock).toHaveBeenCalledTimes(1);
      expect(getActiveQueryCount()).toBe(activeBefore);
      expect(onStream.mock.calls.filter(([event]) => event.type === 'result')).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(1);
      expect(queryMock).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1999);
      expect(queryMock).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(await pending).toMatchObject({
        success: true, content: 'final answer', sessionId: 'final-session', structuredOutput: { ok: true },
      });
      expect(queryMock).toHaveBeenCalledTimes(3);
      expect(onStream.mock.calls.filter(([event]) => event.type === 'result')).toHaveLength(1);
      expect(getActiveQueryCount()).toBe(activeBefore);
      for (const [request] of queryMock.mock.calls) {
        expect(request.prompt).toBe('original prompt');
        expect(request.options).toMatchObject({
          cwd: '/tmp/project', model: 'sonnet', resume: 'original-session',
          allowedTools: ['Read'], skills: [], outputFormat: { type: 'json_schema', schema: options.outputSchema },
          mcpServers: options.mcpServers,
        });
        expect(request.options.permissionMode).not.toBe('bypassPermissions');
      }
    },
  );

  it.each([
    'usage_limit_exceeded',
    'HTTP 429: Your workspace is out of credits. Add credits to continue.',
    'You hit your spend cap set in your workspace. Increase your spend cap to continue. HTTP 429',
  ])('Failed result No retry: %s', async (message) => {
    queryMock.mockReturnValue(createMockQuery([createResultMessage({
      subtype: 'error_during_execution', is_error: true, errors: [message],
    })]));
    const result = await new QueryExecutor().execute('prompt', { cwd: '/tmp/project', sessionId: 'resume' });
    expect(result).toMatchObject({ success: false, content: '', errorKind: 'rate_limit' });
    expect(queryMock).toHaveBeenCalledTimes(1);
  });

  it('If you get cut off during 429 retrys, do not make additional query', async () => {
    queryMock.mockReturnValueOnce(createMockQuery([], new Error('HTTP 429: Too Many Requests')))
      .mockReturnValue(createMockQuery([createRateLimitEventMessage({ status: 'rejected' })]));
    const pending = new QueryExecutor().execute('prompt', { cwd: '/tmp/project' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(await pending).toMatchObject({ success: false, errorKind: 'rate_limit' });
    await vi.advanceTimersByTimeAsync(121_000);
    expect(queryMock).toHaveBeenCalledTimes(2);
  });

  it('If we stop while 429 wait, we’ll release the registration without adding the query', async () => {
    queryMock.mockReturnValue(createMockQuery([], new Error('HTTP 429: Too Many Requests')));
    const controller = new AbortController();
    const activeBefore = getActiveQueryCount();
    const pending = new QueryExecutor().execute('prompt', { cwd: '/tmp/project', abortSignal: controller.signal });
    await vi.advanceTimersByTimeAsync(500);
    controller.abort();
    await vi.advanceTimersByTimeAsync(121_000);
    expect(await pending).toMatchObject({ success: false, interrupted: true });
    expect(queryMock).toHaveBeenCalledTimes(1);
    expect(getActiveQueryCount()).toBe(activeBefore);
  });
});

describe('QueryExecutor rate limit cause preservation', () => {
  it('Keep the existing structure output contained in the normal i_error result', async () => {
    queryMock.mockReturnValue(createMockQuery([createResultMessage({
      is_error: true, result: 'partial answer', structured_output: { partial: true },
    })]));
    const result = await new QueryExecutor().execute('prompt', { cwd: '/tmp/project' });
    expect(result).toMatchObject({ success: false, content: 'partial answer', structuredOutput: { partial: true } });
    expect(result.errorKind).toBeUndefined();
    expect(queryMock).toHaveBeenCalledOnce();
  });

  it('This function returns the value of the value of the value of the value of the value of the value', async () => {
    vi.useFakeTimers();
    queryMock.mockReturnValue(createMockQuery([createResultMessage({ is_error: true, result: 'HTTP 429: Too Many Requests' })]));
    const onStream = vi.fn();
    const pending = new QueryExecutor().execute('prompt', { cwd: '/tmp/project', onStream });
    await vi.advanceTimersByTimeAsync(121_000);
    expect(await pending).toMatchObject({ success: false, content: '', errorKind: 'rate_limit' });
    expect(queryMock).toHaveBeenCalledTimes(9);
    expect(onStream.mock.calls.filter(([event]) => event.type === 'result')).toHaveLength(1);
    expect(onStream).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'result', data: expect.objectContaining({
      result: '', success: false, error: 'HTTP 429: Too Many Requests',
    }) }));
    vi.useRealTimers();
  });

  it('We’re going to use api_error_status', async () => {
    vi.useFakeTimers();
    queryMock.mockReturnValueOnce(createMockQuery([createResultMessage({ is_error: true, api_error_status: 429, result: 'request rejected' })]))
      .mockReturnValueOnce(createMockQuery([createResultMessage({ result: 'final answer' })]));
    const pending = new QueryExecutor().execute('prompt', { cwd: '/tmp/project' });
    await vi.advanceTimersByTimeAsync(999);
    expect(queryMock).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect(await pending).toMatchObject({ success: true, content: 'final answer' });
    expect(queryMock).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it('We’re going to call this api_error_status', async () => {
    queryMock.mockReturnValue(createMockQuery([createResultMessage({ is_error: true, api_error_status: 429, result: 'usage_limit_exceeded' })]));
    expect(await new QueryExecutor().execute('prompt', { cwd: '/tmp/project' })).toMatchObject({ success: false, errorKind: 'rate_limit' });
    expect(queryMock).toHaveBeenCalledOnce();
  });

  it('The result api_error_status will not be classified as a failure input', async () => {
    queryMock.mockReturnValue(createMockQuery([createResultMessage({ is_error: false, api_error_status: 429, result: 'final answer' })]));
    expect(await new QueryExecutor().execute('prompt', { cwd: '/tmp/project' })).toMatchObject({ success: true, content: 'final answer' });
    expect(queryMock).toHaveBeenCalledOnce();
  });

  it('Retry text quotes without confusing empty-lit attribute', async () => {
    vi.useFakeTimers();
    queryMock.mockReturnValueOnce(createMockQuery([
      createAssistantTextMessage('Description: usage_limit_exceeded'), createAssistantRateLimitMessage(),
    ])).mockReturnValueOnce(createMockQuery([createResultMessage({ result: 'final answer' })]));
    const pending = new QueryExecutor().execute('prompt', { cwd: '/tmp/project' });
    await vi.advanceTimersByTimeAsync(999);
    expect(queryMock).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect(await pending).toMatchObject({ success: true, content: 'final answer' });
    expect(queryMock).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
  it('Free the query registration by holding the last result callrback failure in response', async () => {
    const activeBefore = getActiveQueryCount();
    queryMock.mockReturnValue(createMockQuery([createResultMessage({ result: 'done' })]));
    const result = await new QueryExecutor().execute('prompt', { cwd: '/tmp/project', onStream: (event) => {
      if (event.type === 'result') throw new Error('stream callback failed');
    } });
    expect(result).toMatchObject({ success: false, error: 'stream callback failed' });
    expect(queryMock).toHaveBeenCalledOnce();
    expect(getActiveQueryCount()).toBe(activeBefore);
  });
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('ansistant.error’s rate_litit ’prefers to extcode 1 after eight retrys', async () => {
    vi.useFakeTimers();
    // Given
    queryMock.mockReturnValue(
      createMockQuery([createAssistantRateLimitMessage()], new Error(EXIT_CODE_MESSAGE)),
    );
    const executor = new QueryExecutor();

    // When
    const pending = executor.execute('test prompt', { cwd: '/tmp/project' });
    await vi.advanceTimersByTimeAsync(121_000);
    const result = await pending;

    // Then
    expect(result.success).toBe(false);
    expect(result.error).toBe(RATE_LIMIT_MESSAGE);
    expect(result.errorKind).toBe('rate_limit');
    expect(queryMock).toHaveBeenCalledTimes(9);
  });

  it('Returns the details of SDKent if rate_limit_event is observed', async () => {
    // Given
    queryMock.mockReturnValue(
      createMockQuery([
        createRateLimitEventMessage({ status: 'rejected' }),
      ], new Error(EXIT_CODE_MESSAGE)),
    );
    const executor = new QueryExecutor();

    // When
    const result = await executor.execute('test prompt', { cwd: '/tmp/project' });

    // Then
    expect(result.success).toBe(false);
    expect(result.error).toContain('Claude SDK rate limit event: status=rejected');
    expect(result.error).toContain('overageDisabledReason=out_of_credits');
    expect(result.errorKind).toBe('rate_limit');
    expect(queryMock).toHaveBeenCalledTimes(1);
  });

  it('status=allowed Okay overageStatus=rejected But... rate_limit Complete requests without handling', async () => {
    // overage Not provided by organizations overageStatus but always 'rejected' It’s gonna be
    // If base status is 'subspected' the request will succeed, so the request will not be rate_litit.
    // Given
    queryMock.mockReturnValue(
      createMockQuery([
        createRateLimitEventMessage({
          status: 'allowed',
          overageStatus: 'rejected',
        }),
        createAssistantTextMessage('ok'),
        createResultMessage({ subtype: 'success', result: 'ok' }),
      ]),
    );
    const executor = new QueryExecutor();

    // When
    const result = await executor.execute('test prompt', { cwd: '/tmp/project' });

    // Then
    expect(result.success).toBe(true);
    expect(result.content).toBe('ok');
    expect(result.errorKind).toBeUndefined();
    expect(queryMock).toHaveBeenCalledTimes(1);
  });

  it('status=rejected But... overageStatus=allowed Okay overage and remedy rate_limit Don’t handle', async () => {
    // Given
    queryMock.mockReturnValue(
      createMockQuery([
        createRateLimitEventMessage({
          status: 'rejected',
          overageStatus: 'allowed',
        }),
        createAssistantTextMessage('ok'),
        createResultMessage({ subtype: 'success', result: 'ok' }),
      ]),
    );
    const executor = new QueryExecutor();

    // When
    const result = await executor.execute('test prompt', { cwd: '/tmp/project' });

    // Then
    expect(result.success).toBe(true);
    expect(result.content).toBe('ok');
    expect(result.errorKind).toBeUndefined();
    expect(queryMock).toHaveBeenCalledTimes(1);
  });

  it('Returns the statement if the result statement of the Clade request is shown by the line limit', async () => {
    // Given
    queryMock.mockReturnValue(
      createMockQuery([
        createResultMessage({
          subtype: 'error',
          result: "You're out of extra usage. Please retry later.",
        }),
      ], new Error(EXIT_CODE_MESSAGE)),
    );
    const executor = new QueryExecutor();

    // When
    const result = await executor.execute('test prompt', { cwd: '/tmp/project' });

    // Then
    expect(result.success).toBe(false);
    expect(result.error).toBe("You're out of extra usage. Please retry later.");
    expect(result.errorKind).toBe('rate_limit');
    expect(queryMock).toHaveBeenCalledTimes(1);
  });

  it('Brad SDK HTTP 429 returns normal_release of sdk_error eight times', async () => {
    vi.useFakeTimers();
    // Given
    queryMock.mockReturnValue(
      createMockQuery([], new Error('HTTP 429: rate limit exceeded')),
    );
    const executor = new QueryExecutor();

    // When
    const pending = executor.execute('test prompt', { cwd: '/tmp/project' });
    await vi.advanceTimersByTimeAsync(0);
    for (const [index, delay] of [1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000].entries()) {
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(queryMock).toHaveBeenCalledTimes(index + 1);
      await vi.advanceTimersByTimeAsync(1);
      expect(queryMock).toHaveBeenCalledTimes(index + 2);
    }
    const result = await pending;

    // Then
    expect(result.success).toBe(false);
    expect(result.content).toBe('');
    expect(result.error).toBe('HTTP 429: rate limit exceeded');
    expect(result.errorKind).toBe('rate_limit');
    expect(result.rateLimitInfo?.source).toBe('sdk_error');
    expect(queryMock).toHaveBeenCalledTimes(9);
  });

  it('Returns the text if the line limit is shown only in an ansistant text', async () => {
    // Given
    queryMock.mockReturnValue(
      createMockQuery([
        createAssistantTextMessage("You're out of extra usage. Please retry later."),
      ], new Error(EXIT_CODE_MESSAGE)),
    );
    const executor = new QueryExecutor();

    // When
    const result = await executor.execute('test prompt', { cwd: '/tmp/project' });

    // Then
    expect(result.success).toBe(false);
    expect(result.error).toBe("You're out of extra usage. Please retry later.");
    expect(result.errorKind).toBe('rate_limit');
    expect(queryMock).toHaveBeenCalledTimes(1);
  });

  it('General line limit / 429 text does not set rate_limited', async () => {
    // Given
    queryMock.mockReturnValue(
      createMockQuery([
        createAssistantTextMessage('Documented rate limit fallback behavior for issue 429.'),
        createResultMessage({
          subtype: 'success',
          result: 'Documented rate limit fallback behavior for issue 429.',
        }),
      ]),
    );
    const executor = new QueryExecutor();

    // When
    const result = await executor.execute('test prompt', { cwd: '/tmp/project' });

    // Then
    expect(result.success).toBe(true);
    expect(result.content).toBe('Documented rate limit fallback behavior for issue 429.');
    expect(result.errorKind).toBeUndefined();
  });

  it('Do not use line_limited if extant text only quotes notifications', async () => {
    // Given: File contents report contains the same word as rate license notification (#1674)
    const reply = 'marker.txt Contents: This repository detection pattern is usage_limit_exceeded That’s right.';
    queryMock.mockReturnValue(
      createMockQuery([
        createAssistantTextMessage(reply),
        createResultMessage({ subtype: 'success', result: reply }),
      ]),
    );
    const executor = new QueryExecutor();

    // When
    const result = await executor.execute('test prompt', { cwd: '/tmp/project' });

    // Then
    expect(result.success).toBe(true);
    expect(result.content).toBe(reply);
    expect(result.errorKind).toBeUndefined();
    expect(result.rateLimitInfo).toBeUndefined();
  });

  it('Do not allow part of multiple lines of ansistant text to have the same shape as the notification statement', async () => {
    // Given: Continues the description by quoting every line of notifications
    const reply = [
      'Claude CLI returns the following statement when the upper limit is reached.',
      "You're out of extra usage · resets 2:30pm (Asia/Tokyo)",
      'Please add this statement to the detection object.',
    ].join('\n');
    queryMock.mockReturnValue(
      createMockQuery([
        createAssistantTextMessage(reply),
        createResultMessage({ subtype: 'success', result: reply }),
      ]),
    );
    const executor = new QueryExecutor();

    // When
    const result = await executor.execute('test prompt', { cwd: '/tmp/project' });

    // Then
    expect(result.success).toBe(true);
    expect(result.errorKind).toBeUndefined();
  });

  it('Even if the previous ansistant message is a normal text, the post-recorded message will be detected as rate_required', async () => {
    // After a normal response, a notification message will be delivered as a single message
    const query = createMockQueryThatFailsAfterFirstMessage(
      createAssistantTextMessage("You're out of extra usage · resets 2:30pm (Asia/Tokyo)"),
      [createAssistantTextMessage('Check the file.')],
    );
    queryMock.mockReturnValue(query);
    const executor = new QueryExecutor();

    // When
    const result = await executor.execute('test prompt', { cwd: '/tmp/project' });

    // Then
    expect(result.success).toBe(false);
    expect(result.error).toBe("You're out of extra usage · resets 2:30pm (Asia/Tokyo)");
    expect(result.errorKind).toBe('rate_limit');
    expect(result.rateLimitInfo?.source).toBe('stream_marker');
  });

  it('When the stream text is detected, stop subscribed as rate_limited', async () => {
    // Given
    const query = createMockQueryThatFailsAfterFirstMessage(
      createAssistantTextMessage("You're out of extra usage · resets 2:30pm (Asia/Tokyo)"),
    );
    queryMock.mockReturnValue(query);
    const executor = new QueryExecutor();

    // When
    const result = await executor.execute('test prompt', { cwd: '/tmp/project' });

    // Then
    expect(result.success).toBe(false);
    expect(result.content).toBe('');
    expect(result.error).toBe("You're out of extra usage · resets 2:30pm (Asia/Tokyo)");
    expect(result.errorKind).toBe('rate_limit');
    expect(query.state.afterMarkerPulled).toBe(false);
    expect(queryMock).toHaveBeenCalledTimes(1);
  });

  it('A temporary LatLitmite with sessionId holds the return and retrys eight times', async () => {
    vi.useFakeTimers();
    // Given
    queryMock.mockImplementation(() => (
      createMockQuery([createAssistantRateLimitMessage()], new Error(EXIT_CODE_MESSAGE))
    ));
    const executor = new QueryExecutor();

    // When
    const pending = executor.execute('test prompt', {
      cwd: '/tmp/project',
      sessionId: 'resume-session-1',
    });
    await vi.advanceTimersByTimeAsync(121_000);
    const result = await pending;

    // Then
    expect(result.error).toBe(RATE_LIMIT_MESSAGE);
    expect(result.errorKind).toBe('rate_limit');
    expect(queryMock).toHaveBeenCalledTimes(9);
    for (const [request] of queryMock.mock.calls) {
      expect(request.options.resume).toBe('resume-session-1');
    }
  });

  it('sessionId In Pre run rejected  rate_limit_event If you observe no-resume retry Don’t do', async () => {
    // Given
    queryMock.mockImplementation(() => (
      createMockQuery([
        createRateLimitEventMessage({ status: 'rejected' }),
      ], new Error(EXIT_CODE_MESSAGE))
    ));
    const executor = new QueryExecutor();

    // When
    const result = await executor.execute('test prompt', {
      cwd: '/tmp/project',
      sessionId: 'resume-session-1',
    });

    // Then
    expect(result.error).toContain('Claude SDK rate limit event: status=rejected');
    expect(result.errorKind).toBe('rate_limit');
    expect(queryMock).toHaveBeenCalledTimes(1);
    expect(
      (queryMock.mock.calls[0]?.[0] as { options?: { resume?: string } }).options?.resume,
    ).toBe('resume-session-1');
  });

  it('No RedLime signal', async () => {
    // Given
    queryMock.mockImplementation(() => createMockQuery([], new Error(EXIT_CODE_MESSAGE)));
    const executor = new QueryExecutor();
    const onActivity = vi.fn();

    // When
    const result = await executor.execute('test prompt', {
      cwd: '/tmp/project',
      sessionId: 'resume-session-1',
      onActivity,
    });

    // Then
    expect(result.error).toBe(EXIT_CODE_MESSAGE);
    expect(queryMock).toHaveBeenCalledTimes(2);
    expect(onActivity).toHaveBeenCalledTimes(2);
    expect(onActivity).toHaveBeenNthCalledWith(1, { kind: 'attempt_started' });
    expect(onActivity).toHaveBeenNthCalledWith(2, { kind: 'attempt_started' });
    expect(onActivity.mock.invocationCallOrder[1]).toBeLessThan(
      queryMock.mock.invocationCallOrder[1]!,
    );
    expect(
      (queryMock.mock.calls[0]?.[0] as { options?: { resume?: string } }).options?.resume,
    ).toBe('resume-session-1');
    expect(
      (queryMock.mock.calls[1]?.[0] as { options?: { resume?: string } }).options?.resume,
    ).toBeUndefined();
  });

  it('We’re not going to do the same procedure again', async () => {
    const toolUse = {
      type: 'assistant', message: { content: [{ type: 'tool_use', id: 'tool-1', name: 'Bash', input: { command: 'touch marker' } }] },
      session_id: 'resume-session-1',
    };
    queryMock.mockReturnValueOnce(createMockQuery([toolUse], new Error(EXIT_CODE_MESSAGE)))
      .mockImplementation(() => { throw new Error('unexpected retry'); });
    const onActivity = vi.fn();

    const result = await new QueryExecutor().execute('prompt', {
      cwd: '/tmp/project', sessionId: 'resume-session-1', onActivity,
    });

    expect(result).toMatchObject({ success: false, content: '', error: EXIT_CODE_MESSAGE });
    expect(queryMock).toHaveBeenCalledOnce();
    expect(queryMock.mock.calls[0]?.[0].options.resume).toBe('resume-session-1');
    expect(onActivity).toHaveBeenCalledOnce();
  });

  it('Keep SDK’s empty kill permission list even when trying to retry invalid return failures', async () => {
    queryMock.mockImplementation(() => createMockQuery([], new Error(EXIT_CODE_MESSAGE)));
    const executor = new QueryExecutor();

    await executor.execute('test prompt', {
      cwd: '/tmp/project',
      sessionId: 'resume-session-1',
      skillsEnabled: false,
    });

    expect(queryMock).toHaveBeenCalledTimes(2);
    expect((queryMock.mock.calls[0]?.[0] as { options?: { skills?: unknown } }).options?.skills).toEqual([]);
    expect((queryMock.mock.calls[1]?.[0] as { options?: { skills?: unknown } }).options?.skills).toEqual([]);
  });

  it.each([
    ['allowed', 'allowed'],
    ['allowed_warning', 'allowed_warning'],
    ['allowed', 'allowed_warning'],
    // overage Not available overageStatus but always rejected but the base is running
    ['allowed', 'rejected'],
    ['allowed_warning', 'rejected'],
    // The base is over-extended, but the upper-age will save you.
    ['rejected', 'allowed'],
    ['rejected', 'allowed_warning'],
  ] as const)(
    'rate_limit_event status=%s overageStatus=%s does not handle failure generic error  no-resume retry Keep me in touch',
    async (status, overageStatus) => {
      // Given
      queryMock.mockImplementation(() => (
        createMockQuery([
          createRateLimitEventMessage({ status, overageStatus }),
        ], new Error(EXIT_CODE_MESSAGE))
      ));
      const executor = new QueryExecutor();

      // When
      const result = await executor.execute('test prompt', {
        cwd: '/tmp/project',
        sessionId: 'resume-session-1',
      });

      // Then
      expect(result.error).toBe(EXIT_CODE_MESSAGE);
      expect(result.errorKind).toBeUndefined();
      expect(queryMock).toHaveBeenCalledTimes(2);
      expect(
        (queryMock.mock.calls[0]?.[0] as { options?: { resume?: string } }).options?.resume,
      ).toBe('resume-session-1');
      expect(
        (queryMock.mock.calls[1]?.[0] as { options?: { resume?: string } }).options?.resume,
      ).toBeUndefined();
    },
  );
});

describe('sdkMessageToStreamEvent', () => {
  it.each([
    { name: 'multiple blocks', metadata: {}, ids: ['A', 'B'], expected: { id: 'A', completedToolIds: ['A', 'B'] } },
    { name: 'reversed blocks', metadata: {}, ids: ['B', 'A'], expected: { id: 'B', completedToolIds: ['B', 'A'] } },
    { name: 'metadata before blocks', metadata: { tool_use_id: 'C', toolUseId: 'ignored' }, ids: ['A', 'B'], expected: { id: 'C', completedToolIds: ['C', 'A', 'B'] } },
    { name: 'camel case metadata', metadata: { toolUseId: 'B' }, ids: ['A', 'B'], expected: { id: 'B', completedToolIds: ['B', 'A'] } },
    { name: 'duplicate ids', metadata: { tool_use_id: 'A' }, ids: ['A', 'A'], expected: { id: 'A' } },
    { name: 'single block', metadata: {}, ids: ['A'], expected: { id: 'A' } },
    { name: 'no ids', metadata: {}, ids: [], expected: {} },
  ])('should preserve the result fields and emit one event for $name', ({ metadata, ids, expected }) => {
    const callback = vi.fn<(event: StreamEvent) => void>();
    const message: SDKUserMessage = {
      type: 'user',
      message: {
        role: 'user',
        content: ids.map((id) => ({ type: 'tool_result', tool_use_id: id, content: 'B' })),
      },
      tool_use_result: { ...metadata, stdout: 'normal output', stderr: 'failed output', is_error: true },
      session_id: 'session-1',
      parent_tool_use_id: null,
    };

    sdkMessageToStreamEvent(message, callback, true);

    expect(callback.mock.calls).toEqual([[{
      type: 'tool_result',
      data: { ...expected, content: 'failed output', isError: true },
    }]]);
  });

  it.each([undefined, null, { content: 'result body' }])('should preserve tool_use_result presence and content handling for %j', (toolUseResult) => {
    const callback = vi.fn<(event: StreamEvent) => void>();
    const message: SDKUserMessage = {
      type: 'user',
      message: {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'A', content: 'first' },
          { type: 'tool_result', tool_use_id: 'B', content: 'second' },
        ],
      },
      tool_use_result: toolUseResult,
      session_id: 'session-1',
      parent_tool_use_id: null,
    };

    sdkMessageToStreamEvent(message, callback, true);

    expect(callback.mock.calls).toEqual(toolUseResult === undefined ? [] : [[{
      type: 'tool_result',
      data: { id: 'A', completedToolIds: ['A', 'B'], content: toolUseResult === null ? '' : 'result body', isError: false },
    }]]);
  });

  it('exports ansistant. error as an assistant_error event', () => {
    const callback = vi.fn<(event: StreamEvent) => void>();

    sdkMessageToStreamEvent(
      {
        type: 'assistant',
        message: { content: [] },
        error: 'rate_limit',
        uuid: 'uuid-1',
        session_id: 'session-1',
        parent_tool_use_id: null,
      } as unknown as Parameters<typeof sdkMessageToStreamEvent>[0],
      callback,
      true,
    );

    expect(callback).toHaveBeenCalledWith({
      type: 'assistant_error',
      data: {
        error: 'rate_limit',
        sessionId: 'session-1',
      },
    });
  });

  it('Release rate_limit_event as the rate_libmit event', () => {
    const callback = vi.fn<(event: StreamEvent) => void>();

    sdkMessageToStreamEvent(
      {
        type: 'rate_limit_event',
        rate_limit_info: {
          status: 'rejected',
          rateLimitType: 'five_hour',
          overageStatus: 'rejected',
          overageDisabledReason: 'out_of_credits',
          resetsAt: 1775059200,
          overageResetsAt: 1775059200,
          isUsingOverage: false,
        },
        uuid: 'uuid-2',
        session_id: 'session-2',
      } as unknown as Parameters<typeof sdkMessageToStreamEvent>[0],
      callback,
      true,
    );

    expect(callback).toHaveBeenCalledWith({
      type: 'rate_limit',
      data: {
        sessionId: 'session-2',
        status: 'rejected',
        rateLimitType: 'five_hour',
        overageStatus: 'rejected',
        overageDisabledReason: 'out_of_credits',
        resetsAt: 1775059200,
        overageResetsAt: 1775059200,
        isUsingOverage: false,
      },
    });
  });
});

describe('QueryExecutor CLI path from the managed SDK', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  // Runs one query while the loader reports a verified managed CLI, and returns the CLI the SDK was given.
  async function cliGivenToTheQuery(configured?: string): Promise<string | undefined> {
    const loaded = await managedLoader.loadManagedSdk('claude-sdk');
    const load = vi.spyOn(managedLoader, 'loadManagedSdk')
      .mockResolvedValue({ ...loaded, cliPath: '/managed/claude' } as typeof loaded);
    queryMock.mockReturnValueOnce(createMockQuery([{ type: 'result', subtype: 'success', result: 'done' }]));
    try {
      const result = await new QueryExecutor().execute('run', {
        cwd: '/tmp/project', pathToClaudeCodeExecutable: configured,
      });
      expect(result).toMatchObject({ success: true, content: 'done' });
      expect(load).toHaveBeenCalledExactlyOnceWith('claude-sdk');
    } finally {
      load.mockRestore();
    }
    expect(queryMock).toHaveBeenCalledOnce();
    return (queryMock.mock.calls[0]![0] as { options: Options }).options.pathToClaudeCodeExecutable;
  }

  it('passes the integrity-checked CLI path to the SDK query when claude_cli_path is not set', async () => {
    expect(await cliGivenToTheQuery()).toBe('/managed/claude');
  });

  it('keeps the configured claude_cli_path over the managed CLI path', async () => {
    expect(await cliGivenToTheQuery('/configured/claude')).toBe('/configured/claude');
  });
});
