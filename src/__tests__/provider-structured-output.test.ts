/**
 * Provider layer structured output tests.
 *
 * Verifies native structured output providers pass `outputSchema` through
 * and providers without native support do not.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockLogger } = vi.hoisted(() => ({
  mockLogger: {
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

// ===== Claude =====
const {
  mockCallClaude,
  mockCallClaudeCustom,
} = vi.hoisted(() => ({
  mockCallClaude: vi.fn(),
  mockCallClaudeCustom: vi.fn(),
}));

vi.mock('../infra/claude/client.js', () => ({
  callClaude: mockCallClaude,
  callClaudeCustom: mockCallClaudeCustom,
}));

vi.mock('../infra/codex/skill-config.js', () => ({ buildCodexSkillConfig: vi.fn() }));

// ===== Codex =====
const {
  mockCallCodex,
  mockCallCodexCustom,
} = vi.hoisted(() => ({
  mockCallCodex: vi.fn(),
  mockCallCodexCustom: vi.fn(),
}));

vi.mock('../infra/codex/index.js', () => ({
  callCodex: mockCallCodex,
  callCodexCustom: mockCallCodexCustom,
}));

// ===== OpenCode =====
const {
  mockCallOpenCode,
  mockCallOpenCodeCustom,
} = vi.hoisted(() => ({
  mockCallOpenCode: vi.fn(),
  mockCallOpenCodeCustom: vi.fn(),
}));

vi.mock('../infra/opencode/index.js', () => ({
  callOpenCode: mockCallOpenCode,
  callOpenCodeCustom: mockCallOpenCodeCustom,
}));

// ===== Mock =====
const {
  mockCallMock,
  mockCallMockCustom,
} = vi.hoisted(() => ({
  mockCallMock: vi.fn(),
  mockCallMockCustom: vi.fn(),
}));

vi.mock('../infra/mock/index.js', () => ({
  callMock: mockCallMock,
  callMockCustom: mockCallMockCustom,
}));

// ===== Config (API key resolvers + CLI path resolvers) =====
vi.mock('../infra/config/index.js', () => ({
  resolveAnthropicApiKey: vi.fn(() => undefined),
  resolveOpenaiApiKey: vi.fn(() => undefined),
  resolveCodexCliPath: vi.fn(() => '/opt/codex/bin/codex'),
  resolveClaudeCliPath: vi.fn(() => undefined),
  resolveOpencodeApiKey: vi.fn(() => undefined),
  loadProjectConfig: vi.fn(() => ({})),
}));

vi.mock('../shared/utils/index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../shared/utils/index.js')>();
  return {
    ...actual,
    createLogger: vi.fn(() => mockLogger),
  };
});

// Codex  isInsideGitRepo Bypass
vi.mock('node:child_process', () => ({
  execFileSync: vi.fn(() => 'true'),
}));

import { ClaudeProvider } from '../infra/providers/claude.js';
import { CodexProvider } from '../infra/providers/codex.js';
import { OpenCodeProvider } from '../infra/providers/opencode.js';
import { MockProvider } from '../infra/providers/mock.js';
import { buildCodexSessionConfig } from '../infra/codex/session-config.js';
import type { StepProviderOptions } from '../core/models/workflow-types.js';

const SCHEMA = {
  type: 'object',
  properties: { step: { type: 'integer' } },
  required: ['step'],
};

function doneResponse(persona: string, structuredOutput?: Record<string, unknown>) {
  return {
    persona,
    status: 'done' as const,
    content: 'ok',
    timestamp: new Date(),
    structuredOutput,
  };
}

// ---------- Claude ----------

describe('ClaudeProvider — structured output', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('supportsStructuredOutput is true', () => {
    const provider = new ClaudeProvider() as { supportsStructuredOutput?: boolean };
    expect(provider.supportsStructuredOutput).toBe(true);
  });

  it('outputSchema  callClaude Contact Us structuredOutput return', async () => {
    mockCallClaude.mockResolvedValue(doneResponse('coder', { step: 2 }));

    const agent = new ClaudeProvider().setup({ name: 'coder' });
    const result = await agent.call('prompt', { cwd: '/tmp', outputSchema: SCHEMA });

    const opts = mockCallClaude.mock.calls[0]?.[2];
    expect(opts).toHaveProperty('outputSchema', SCHEMA);
    expect(result.structuredOutput).toEqual({ step: 2 });
  });

  it('passing profile_cords.clude.effort to callClaude', async () => {
    mockCallClaude.mockResolvedValue(doneResponse('coder'));

    const agent = new ClaudeProvider().setup({ name: 'coder' });
    await agent.call('prompt', {
      cwd: '/tmp',
      providerOptions: { claude: { effort: 'medium' } },
    });

    const opts = mockCallClaude.mock.calls[0]?.[2];
    expect(opts).toHaveProperty('effort', 'medium');
  });

  it('passing processr_couptions.clude.baseUrl to callClaude', async () => {
    mockCallClaude.mockResolvedValue(doneResponse('coder'));
    const providerOptions = {
      claude: { baseUrl: 'http://127.0.0.1:8787' },
    } as unknown as StepProviderOptions;

    const agent = new ClaudeProvider().setup({ name: 'coder' });
    await agent.call('prompt', {
      cwd: '/tmp',
      providerOptions,
    });

    const opts = mockCallClaude.mock.calls[0]?.[2];
    expect(opts).toHaveProperty('baseUrl', 'http://127.0.0.1:8787');
  });

  it('provider_options.claude.skills.enabled  callClaude Pass to', async () => {
    mockCallClaude.mockResolvedValue(doneResponse('coder'));
    const providerOptions = {
      claude: { skills: { enabled: false } },
    } as unknown as StepProviderOptions;

    const agent = new ClaudeProvider().setup({ name: 'coder' });
    await agent.call('prompt', { cwd: '/tmp', providerOptions });

    const opts = mockCallClaude.mock.calls[0]?.[2];
    expect(opts).toHaveProperty('skillsEnabled', false);
  });

  it('systemPrompt When specified outputSchema  callClaudeCustom Passed to', async () => {
    mockCallClaudeCustom.mockResolvedValue(doneResponse('judge', { step: 1 }));

    const agent = new ClaudeProvider().setup({ name: 'judge', systemPrompt: 'You are a judge.' });
    const result = await agent.call('prompt', { cwd: '/tmp', outputSchema: SCHEMA });

    const opts = mockCallClaudeCustom.mock.calls[0]?.[3];
    expect(opts).toHaveProperty('outputSchema', SCHEMA);
    expect(result.structuredOutput).toEqual({ step: 1 });
  });

  it('Pass specified runtime permission to the Claude SDK client', async () => {
    mockCallClaudeCustom.mockResolvedValue(doneResponse('selector', {}));

    const agent = new ClaudeProvider().setup({ name: 'selector', systemPrompt: 'Select reviewers.' });
    await agent.call('prompt', {
      cwd: '/tmp',
      permissionMode: 'readonly',
      allowedTools: [],
      mcpServers: {},
    });

    expect(mockCallClaudeCustom.mock.calls[0]?.[3]).toMatchObject({
      permissionMode: 'readonly',
      allowedTools: [],
      mcpServers: {},
    });
  });

  it('isolated structured execution forwards the strict marker and clears ambient inputs', async () => {
    mockCallClaudeCustom.mockResolvedValue(doneResponse('selector', { step: 1 }));

    const agent = new ClaudeProvider().setupIsolatedStructured({
      name: 'selector',
      systemPrompt: 'Select reviewers.',
    });
    await agent.call('prompt', {
      cwd: '/tmp',
      sessionId: 'ambient-session',
      allowedTools: ['Read'],
      mcpServers: { docs: { command: 'docs-mcp', args: ['serve'] } },
      imageAttachments: [{ placeholder: '[Image #1]', path: '/tmp/image.png' }],
      outputSchema: SCHEMA,
    });

    expect(mockCallClaudeCustom.mock.calls[0]?.[3]).toMatchObject({
      internalAgentIsolation: 'strict-readonly',
      sessionId: undefined,
      allowedTools: [],
      mcpServers: undefined,
      imageAttachments: undefined,
      outputSchema: SCHEMA,
    });
  });

  it('structuredOutput If not undefined', async () => {
    mockCallClaude.mockResolvedValue(doneResponse('coder'));

    const agent = new ClaudeProvider().setup({ name: 'coder' });
    const result = await agent.call('prompt', { cwd: '/tmp', outputSchema: SCHEMA });

    expect(result.structuredOutput).toBeUndefined();
  });

  it('outputSchema is not specified', async () => {
    mockCallClaude.mockResolvedValue(doneResponse('coder'));

    const agent = new ClaudeProvider().setup({ name: 'coder' });
    await agent.call('prompt', { cwd: '/tmp' });

    const opts = mockCallClaude.mock.calls[0]?.[2];
    expect(opts.outputSchema).toBeUndefined();
  });

  it('imageAttachments  callClaude Pass to', async () => {
    mockCallClaude.mockResolvedValue(doneResponse('coder'));
    const imageAttachments = [{ placeholder: '[Image #1]', path: '/tmp/image-1.png' }];

    const agent = new ClaudeProvider().setup({ name: 'coder' });
    await agent.call('prompt', { cwd: '/tmp', imageAttachments });

    const opts = mockCallClaude.mock.calls[0]?.[2];
    expect(opts).toHaveProperty('imageAttachments', imageAttachments);
  });

  it('childProcessEnv  callClaude Pass to', async () => {
    mockCallClaude.mockResolvedValue(doneResponse('coder'));
    const childProcessEnv = { TAKT_OBSERVABILITY: '{"enabled":true}' };

    const agent = new ClaudeProvider().setup({ name: 'coder' });
    await agent.call('prompt', { cwd: '/tmp', childProcessEnv });

    const opts = mockCallClaude.mock.calls[0]?.[2];
    expect(opts).toHaveProperty('childProcessEnv', childProcessEnv);
  });

  it('systemPrompt When specified childProcessEnv  callClaudeCustom Passed to', async () => {
    mockCallClaudeCustom.mockResolvedValue(doneResponse('judge'));
    const childProcessEnv = { TAKT_OBSERVABILITY: '{"enabled":true}' };

    const agent = new ClaudeProvider().setup({ name: 'judge', systemPrompt: 'sys' });
    await agent.call('prompt', { cwd: '/tmp', childProcessEnv });

    const opts = mockCallClaudeCustom.mock.calls[0]?.[3];
    expect(opts).toHaveProperty('childProcessEnv', childProcessEnv);
  });

});

// ---------- Codex ----------

describe('CodexProvider — structured output', () => {
  it.each([undefined, 'judge system prompt'])('isolates the judge from a manager hook and disables hooks at the SDK configuration boundary (system prompt: %s)', async (systemPrompt) => {
    vi.clearAllMocks();
    mockCallCodex.mockResolvedValue(doneResponse('structured-output-fixture'));
    mockCallCodexCustom.mockResolvedValue(doneResponse('structured-output-fixture'));
    await new CodexProvider().setupIsolatedStructured({ name: 'structured-output-fixture', systemPrompt }).call('judge', {
      cwd: '/tmp', sessionId: 'manager-session', permissionMode: 'full', outputSchema: SCHEMA,
      providerOptions: { codex: { fastMode: true } },
      preparedMcp: { dispose: async () => {}, config: { mcp_servers: { manager: { command: 'node' } } } },
    });
    const calls = systemPrompt === undefined ? mockCallCodex.mock.calls : mockCallCodexCustom.mock.calls;
    const options = calls[0]![systemPrompt === undefined ? 2 : 3];
    expect(options).toMatchObject({ internalAgentIsolation: 'strict-readonly', sessionId: undefined, permissionMode: 'readonly', preparedMcp: undefined });
    const { config } = buildCodexSessionConfig(options);
    expect(config.features).toMatchObject({ hooks: false, fast_mode: true });
    expect(config.mcp_servers).toBeUndefined();
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('supportsStructuredOutput is true', () => {
    const provider = new CodexProvider() as { supportsStructuredOutput?: boolean };
    expect(provider.supportsStructuredOutput).toBe(true);
  });

  it('outputSchema  callCodexCustom Contact Us structuredOutput return', async () => {
    mockCallCodexCustom.mockResolvedValue(doneResponse('coder', { step: 2 }));

    const agent = new CodexProvider().setup({ name: 'coder' });
    const result = await agent.call('prompt', { cwd: '/tmp', outputSchema: SCHEMA });

    const opts = mockCallCodexCustom.mock.calls[0]?.[3];
    expect(opts).toHaveProperty('outputSchema', SCHEMA);
    expect(opts).toHaveProperty('codexPathOverride', '/opt/codex/bin/codex');
    expect(result.structuredOutput).toEqual({ step: 2 });
  });

  it('Use Codex SDK path with fixed development instructions when not specified', async () => {
    mockCallCodexCustom.mockResolvedValue(doneResponse('coder', { step: 2 }));

    const agent = new CodexProvider().setup({ name: 'coder' });
    await agent.call('prompt', {
      cwd: '/tmp',
      outputSchema: SCHEMA,
    });

    expect(mockCallCodex).not.toHaveBeenCalled();
    expect(mockCallCodexCustom).toHaveBeenCalledOnce();
    const [name, prompt, instructions, options] = mockCallCodexCustom.mock.calls[0]!;
    expect(name).toBe('coder');
    expect(JSON.parse(prompt)).toEqual({ taktCurrentInstructions: null, userInstruction: 'prompt' });
    expect(instructions).toEqual(expect.any(String));
    expect(instructions).toContain('taktCurrentInstructions');
    expect(options).toHaveProperty('outputSchema', SCHEMA);
  });

  it('provider_options.codex.configProfile So let’s say I run this strict isolated structured Pass to the execution', async () => {
    mockCallCodexCustom.mockResolvedValue(doneResponse('coder'));
    mockCallCodex.mockResolvedValue(doneResponse('selector'));
    const providerOptions = {
      codex: { configProfile: 'automation-review', permissionControl: 'codex' },
    } as unknown as StepProviderOptions;
    const provider = new CodexProvider();

    await provider.setup({ name: 'coder' }).call('prompt', {
      cwd: '/tmp',
      providerOptions,
    });
    await provider.setup({ name: 'coder' }).call('prompt', {
      cwd: '/tmp',
      sessionId: 'existing-thread',
      providerOptions,
    });
    await provider.setupIsolatedStructured({ name: 'selector' }).call('prompt', {
      cwd: '/tmp',
      providerOptions,
      outputSchema: SCHEMA,
    });

    expect(mockCallCodexCustom.mock.calls[0]?.[3]).toHaveProperty('configProfile', 'automation-review');
    expect(mockCallCodexCustom.mock.calls[1]?.[3]).toHaveProperty('configProfile', 'automation-review');
    expect(mockCallCodex.mock.calls[0]?.[2]).toHaveProperty('configProfile', 'automation-review');
  });

  it('provider_options.codex.reasoningEffort  callCodexCustom Pass to', async () => {
    mockCallCodexCustom.mockResolvedValue(doneResponse('coder'));

    const agent = new CodexProvider().setup({ name: 'coder' });
    await agent.call('prompt', {
      cwd: '/tmp',
      providerOptions: { codex: { reasoningEffort: 'high' } },
    });

    const opts = mockCallCodexCustom.mock.calls[0]?.[3];
    expect(opts).toHaveProperty('reasoningEffort', 'high');
  });

  it.each([true, false])('provider_options.codex.fastMode=%s I usually...isolated structured call Pass to', async (fastMode) => {
    mockCallCodexCustom.mockResolvedValue(doneResponse('coder'));
    mockCallCodex.mockResolvedValue(doneResponse('selector'));
    const providerOptions: StepProviderOptions = {
      codex: { fastMode },
    };
    const provider = new CodexProvider();

    await provider.setup({ name: 'coder' }).call('prompt', {
      cwd: '/tmp',
      providerOptions,
    });
    await provider.setupIsolatedStructured({ name: 'selector' }).call('prompt', {
      cwd: '/tmp',
      providerOptions,
      outputSchema: SCHEMA,
    });

    expect(mockCallCodexCustom.mock.calls[0]?.[3]).toHaveProperty('fastMode', fastMode);
    expect(mockCallCodex.mock.calls[0]?.[2]).toHaveProperty('fastMode', fastMode);
  });

  it('provider_options.codex.baseUrl  callCodexCustom Pass to', async () => {
    mockCallCodexCustom.mockResolvedValue(doneResponse('coder'));
    const providerOptions = {
      codex: { baseUrl: 'http://127.0.0.1:8787/v1' },
    } as unknown as StepProviderOptions;

    const agent = new CodexProvider().setup({ name: 'coder' });
    await agent.call('prompt', {
      cwd: '/tmp',
      providerOptions,
    });

    const opts = mockCallCodexCustom.mock.calls[0]?.[3];
    expect(opts).toHaveProperty('baseUrl', 'http://127.0.0.1:8787/v1');
  });

  it('provider_options.codex.skills  callCodexCustom Pass to', async () => {
    mockCallCodexCustom.mockResolvedValue(doneResponse('coder'));

    const agent = new CodexProvider().setup({ name: 'coder' });
    await agent.call('prompt', {
      cwd: '/tmp',
      providerOptions: {
        codex: { skills: { repo: true, user: false } },
      },
    });

    const opts = mockCallCodexCustom.mock.calls[0]?.[3];
    expect(opts).toHaveProperty('skills', { repo: true, user: false });
  });

  it('provider_options.codex.skills unspecified value false Let’s go callCodexCustom Pass to', async () => {
    mockCallCodexCustom.mockResolvedValue(doneResponse('coder'));

    const agent = new CodexProvider().setup({ name: 'coder' });
    await agent.call('prompt', { cwd: '/tmp' });

    const opts = mockCallCodexCustom.mock.calls[0]?.[3];
    expect(opts).toHaveProperty('skills', { repo: false, user: false });
  });

  it('Pass specified runtime permissions and options to the index client', async () => {
    mockCallCodexCustom.mockResolvedValue(doneResponse('selector', {}));

    const agent = new CodexProvider().setup({ name: 'selector', systemPrompt: 'Select reviewers.' });
    await agent.call('prompt', {
      cwd: '/tmp',
      permissionMode: 'readonly',
      allowedTools: [],
      mcpServers: {},
      outputSchema: SCHEMA,
      providerOptions: {
        codex: {
          networkAccess: false,
          skills: { repo: true, user: false },
        },
      },
    });

    expect(mockCallCodexCustom.mock.calls[0]?.[3]).toMatchObject({
      permissionMode: 'readonly',
      outputSchema: SCHEMA,
      networkAccess: false,
      skills: { repo: true, user: false },
    });
  });

  it.each([false, true])('permission_control=codex  provider options (networkAccess=%s) with normal routes strict isolated structured Pass to the route', async (networkAccess) => {
    mockCallCodexCustom.mockResolvedValue(doneResponse('coder'));
    mockCallCodex.mockResolvedValue(doneResponse('selector'));
    const providerOptions: StepProviderOptions = {
      codex: {
        permissionControl: 'codex',
        networkAccess,
        reasoningEffort: 'high',
        fastMode: true,
        skills: { repo: true, user: true },
      },
    };

    const provider = new CodexProvider();
    await provider.setup({ name: 'coder' }).call('prompt', {
      cwd: '/tmp',
      permissionMode: 'edit',
      providerOptions,
    });
    expect(mockCallCodexCustom.mock.calls[0]?.[3]).toMatchObject({
      permissionMode: 'edit',
      permissionControl: 'codex',
      networkAccess,
      reasoningEffort: 'high',
      fastMode: true,
      skills: { repo: true, user: true },
    });

    await provider.setupIsolatedStructured({ name: 'selector' }).call('prompt', {
      cwd: '/tmp',
      permissionMode: 'full',
      providerOptions,
      outputSchema: SCHEMA,
    });
    expect(mockCallCodex.mock.calls[0]?.[2]).toMatchObject({
      permissionMode: 'readonly',
      permissionControl: 'codex',
      networkAccess,
      reasoningEffort: 'high',
      fastMode: true,
      skills: { repo: false, user: false },
    });
  });

  it('childProcessEnv  callCodexCustom Pass to', async () => {
    mockCallCodexCustom.mockResolvedValue(doneResponse('coder'));
    const childProcessEnv = { TAKT_OBSERVABILITY: '{"enabled":true}' };

    const agent = new CodexProvider().setup({ name: 'coder' });
    await agent.call('prompt', {
      cwd: '/tmp',
      childProcessEnv,
    });

    const opts = mockCallCodexCustom.mock.calls[0]?.[3];
    expect(opts).toHaveProperty('childProcessEnv', childProcessEnv);
  });

  it('systemPrompt When specified outputSchema  callCodexCustom Passed to', async () => {
    mockCallCodexCustom.mockResolvedValue(doneResponse('judge', { step: 1 }));

    const agent = new CodexProvider().setup({ name: 'judge', systemPrompt: 'sys' });
    const result = await agent.call('prompt', { cwd: '/tmp', outputSchema: SCHEMA });

    const opts = mockCallCodexCustom.mock.calls[0]?.[3];
    expect(opts).toHaveProperty('outputSchema', SCHEMA);
    expect(JSON.parse(mockCallCodexCustom.mock.calls[0]?.[1])).toEqual({
      taktCurrentInstructions: 'sys',
      userInstruction: 'prompt',
    });
    expect(result.structuredOutput).toEqual({ step: 1 });
  });

  it('structuredOutput If not undefined', async () => {
    mockCallCodexCustom.mockResolvedValue(doneResponse('coder'));

    const agent = new CodexProvider().setup({ name: 'coder' });
    const result = await agent.call('prompt', { cwd: '/tmp', outputSchema: SCHEMA });

    expect(result.structuredOutput).toBeUndefined();
  });

  it('outputSchema is not specified', async () => {
    mockCallCodexCustom.mockResolvedValue(doneResponse('coder'));

    const agent = new CodexProvider().setup({ name: 'coder' });
    await agent.call('prompt', { cwd: '/tmp' });

    const opts = mockCallCodexCustom.mock.calls[0]?.[3];
    expect(opts.outputSchema).toBeUndefined();
  });
});

// ---------- OpenCode ----------

describe('OpenCodeProvider — structured output', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('supportsStructuredOutput is true', () => {
    const provider = new OpenCodeProvider() as { supportsStructuredOutput?: boolean };
    expect(provider.supportsStructuredOutput).toBe(true);
  });

  it('outputSchema  callOpenCode Pass to', async () => {
    mockCallOpenCode.mockResolvedValue(doneResponse('coder'));

    const agent = new OpenCodeProvider().setup({ name: 'coder' });
    await agent.call('prompt', {
      cwd: '/tmp',
      model: 'openai/gpt-4',
      outputSchema: SCHEMA,
    });

    const opts = mockCallOpenCode.mock.calls[0]?.[2];
    expect(opts).toHaveProperty('outputSchema', SCHEMA);
  });

  it('provider_options.opencode.variant  callOpenCode Pass to', async () => {
    mockCallOpenCode.mockResolvedValue(doneResponse('coder'));

    const agent = new OpenCodeProvider().setup({ name: 'coder' });
    await agent.call('prompt', {
      cwd: '/tmp',
      model: 'openai/gpt-5',
      providerOptions: {
        opencode: {
          networkAccess: true,
          variant: 'high',
        },
      },
    });

    const opts = mockCallOpenCode.mock.calls[0]?.[2];
    expect(opts).toMatchObject({
      networkAccess: true,
      variant: 'high',
    });
  });

  it('systemPrompt When specified outputSchema  callOpenCodeCustom Pass to', async () => {
    mockCallOpenCodeCustom.mockResolvedValue(doneResponse('judge'));

    const agent = new OpenCodeProvider().setup({ name: 'judge', systemPrompt: 'sys' });
    await agent.call('prompt', {
      cwd: '/tmp',
      model: 'openai/gpt-4',
      outputSchema: SCHEMA,
    });

    const opts = mockCallOpenCodeCustom.mock.calls[0]?.[3];
    expect(opts).toHaveProperty('outputSchema', SCHEMA);
  });

  it('structuredOutput If not undefined', async () => {
    mockCallOpenCode.mockResolvedValue(doneResponse('coder'));

    const agent = new OpenCodeProvider().setup({ name: 'coder' });
    const result = await agent.call('prompt', {
      cwd: '/tmp',
      model: 'openai/gpt-4',
      outputSchema: SCHEMA,
    });

    expect(result.structuredOutput).toBeUndefined();
  });

  it('outputSchema is not specified', async () => {
    mockCallOpenCode.mockResolvedValue(doneResponse('coder'));

    const agent = new OpenCodeProvider().setup({ name: 'coder' });
    await agent.call('prompt', { cwd: '/tmp', model: 'openai/gpt-4' });

    const opts = mockCallOpenCode.mock.calls[0]?.[2];
    expect(opts.outputSchema).toBeUndefined();
  });

  it('childProcessEnv  callOpenCodeCustom Pass to', async () => {
    mockCallOpenCodeCustom.mockResolvedValue(doneResponse('coder'));
    const childProcessEnv = { TAKT_OBSERVABILITY: '{"enabled":true}' };

    const agent = new OpenCodeProvider().setup({ name: 'coder', systemPrompt: 'system' });
    await agent.call('prompt', {
      cwd: '/tmp',
      model: 'openai/gpt-4',
      childProcessEnv,
    });

    const opts = mockCallOpenCodeCustom.mock.calls[0]?.[3];
    expect(opts).toHaveProperty('childProcessEnv', childProcessEnv);
  });

  it('imageAttachments  callOpenCode Log only when non-empty', async () => {
    mockCallOpenCode.mockResolvedValue(doneResponse('coder'));

    const agent = new OpenCodeProvider().setup({ name: 'coder' });
    await agent.call('prompt', {
      cwd: '/tmp',
      model: 'openai/gpt-4',
      imageAttachments: [{ placeholder: '[Image #1]', path: '/tmp/image-1.png' }],
    });

    const opts = mockCallOpenCode.mock.calls[0]?.[2] as Record<string, unknown>;
    expect(opts.imageAttachments).toBeUndefined();
  });
});

// ---------- Mock ----------

describe('MockProvider — structured output', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('supportsStructuredOutput is true', () => {
    const provider = new MockProvider() as { supportsStructuredOutput?: boolean };
    expect(provider.supportsStructuredOutput).toBe(true);
  });

  it('passes allowedTools through to the mock client', async () => {
    mockCallMock.mockResolvedValue(doneResponse('coder'));

    const agent = new MockProvider().setup({ name: 'coder' });
    await agent.call('prompt', {
      cwd: '/tmp',
      allowedTools: ['Read', 'Edit'],
      outputSchema: SCHEMA,
    });

    const opts = mockCallMock.mock.calls[0]?.[2];
    expect(opts).toMatchObject({
      allowedTools: ['Read', 'Edit'],
      outputSchema: SCHEMA,
    });
  });

  it('Log imageAttachments instead of being passed to callMock only when they are not empty', async () => {
    mockCallMock.mockResolvedValue(doneResponse('coder'));

    const agent = new MockProvider().setup({ name: 'coder' });
    await agent.call('prompt', {
      cwd: '/tmp',
      imageAttachments: [{ placeholder: '[Image #1]', path: '/tmp/image-1.png' }],
    });

    const opts = mockCallMock.mock.calls[0]?.[2] as Record<string, unknown>;
    expect(opts.imageAttachments).toBeUndefined();
  });
});

describe('ClaudeProvider abortSignal wiring', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCallClaude.mockResolvedValue(doneResponse('coder'));
  });

  it('ProviderCallOptions.abortSignal  Claude call options Pass to', async () => {
    const provider = new ClaudeProvider();
    const agent = provider.setup({ name: 'coder' });
    const controller = new AbortController();

    await agent.call('test prompt', {
      cwd: '/tmp/project',
      abortSignal: controller.signal,
    });

    expect(mockCallClaude).toHaveBeenCalledTimes(1);
    const callOptions = mockCallClaude.mock.calls[0]?.[2];
    expect(callOptions).toHaveProperty('abortSignal', controller.signal);
  });
});

describe('Provider activity wiring', () => {
  it.each([
    ['claude', () => new ClaudeProvider(), mockCallClaude, undefined],
    ['codex', () => new CodexProvider(), mockCallCodexCustom, undefined],
    ['opencode', () => new OpenCodeProvider(), mockCallOpenCode, 'opencode/big-pickle'],
    ['mock', () => new MockProvider(), mockCallMock, undefined],
  ] as const)('%s provider  onActivity  client Pass to', async (
    _name,
    createProvider,
    callMock,
    model,
  ) => {
    vi.clearAllMocks();
    callMock.mockResolvedValue(doneResponse('coder'));
    const onActivity = vi.fn();

    await createProvider().setup({ name: 'coder' }).call('prompt', {
      cwd: '/tmp/project',
      onActivity,
      ...(model === undefined ? {} : { model }),
    });

    expect(callMock.mock.calls[0]?.at(-1)).toHaveProperty('onActivity', onActivity);
  });
});
