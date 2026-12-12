import { describe, it, expect, beforeAll, afterAll, inject, vi } from 'vitest';
import { getOpenCodeSessionMessages, getOpenCodeSessionSnapshot, resetSharedServer } from '../../src/infra/opencode/client.js';
import { OpenCodeProvider } from '../../src/infra/providers/opencode.js';

const MODEL = process.env.TAKT_E2E_MODEL ?? process.env.OPENCODE_E2E_MODEL ?? 'kimi-code-plan-global/k3';
describe('OpenCode real E2E conversation', () => {
  beforeAll(() => {
    const managedConfigDir = inject('managedConfigDir');
    if (!managedConfigDir) throw new Error('The OpenCode E2E SDK installation is required');
    vi.stubEnv('TAKT_CONFIG_DIR', managedConfigDir);
  });

  afterAll(() => {
    resetSharedServer();
    vi.unstubAllEnvs();
  });

  it('should complete a two-turn conversation with sessionId inheritance', async () => {
    const provider = new OpenCodeProvider();
    const agent = provider.setup({
      name: 'coder',
      systemPrompt: 'You are a concise assistant. Keep all responses under 20 words.',
    });

    // 1 Turns
    const result1 = await agent.call('Say only the word "apple".', {
      cwd: process.cwd(),
      model: MODEL,
    });

    expect(result1.status, result1.error).toBe('done');
    expect(result1.sessionId).toBeDefined();

    // 2 Turns: sessionId Send by inheriting conversationLoop same)
    const result2 = await agent.call('What fruit did I ask you about?', {
      cwd: process.cwd(),
      model: MODEL,
      sessionId: result1.sessionId,
    });

    expect(result2.status, result2.error).toBe('done');
    // I'm re-useing the same session.
    expect(result2.sessionId).toBe(result1.sessionId);
    // If there's a conversation going on, we'll refer to the apple.
    expect(result2.content.toLowerCase()).toContain('apple');
  }, 120_000);

  it('should complete a three-turn conversation without hanging', async () => {
    const provider = new OpenCodeProvider();
    const agent = provider.setup({
      name: 'coder',
      systemPrompt: 'You are a concise assistant. Keep all responses under 20 words.',
    });

    const results = [];
    let prevSessionId: string | undefined;

    const prompts = [
      'Remember the number 42.',
      'What number did I ask you to remember?',
      'Double that number.',
    ];

    for (const prompt of prompts) {
      const result = await agent.call(prompt, {
        cwd: process.cwd(),
        model: MODEL,
        sessionId: prevSessionId,
      });

      expect(result.status, result.error).toBe('done');
      results.push(result);
      prevSessionId = result.sessionId;
    }

    // All turns are using the same session
    expect(results[1].sessionId).toBe(results[0].sessionId);
    expect(results[2].sessionId).toBe(results[0].sessionId);

    // The conversation has been passed down
    expect(results[1].content).toMatch(/42/);
    expect(results[2].content).toMatch(/84/);
  }, 180_000);

  it('should reuse the session and hide tools per prompt when allowedTools is empty', async () => {
    const provider = new OpenCodeProvider();
    const agent = provider.setup({
      name: 'coder',
      systemPrompt: 'You are a concise assistant. Use OpenCode tools when asked to inspect files. Keep final responses under 10 words.',
    });
    const streamEvents: Array<{ type: string; data?: unknown }> = [];

    const result1 = await agent.call('Say only "ready".', {
      cwd: process.cwd(),
      model: MODEL,
      allowedTools: ['Read'],
      onStream: (event) => streamEvents.push(event),
    });

    expect(result1.status, result1.error).toBe('done');
    expect(result1.sessionId).toBeDefined();
    const sessionId = result1.sessionId;
    if (!sessionId) {
      throw new Error('OpenCode session ID is required for permission verification');
    }
    // Session permission allows edit/ write and denies
    // Recipeded ruleset phase limit is supported by per-prompt tools map
    expect(streamEvents).toContainEqual({
      type: 'permission_summary',
      data: expect.objectContaining({
        allowedTools: ['Read'],
        resolvedPermissions: [
          { permission: '*', pattern: '*', action: 'deny' },
          { permission: 'read', pattern: '*', action: 'allow' },
          { permission: 'edit', pattern: '*', action: 'allow' },
          { permission: 'write', pattern: '*', action: 'allow' },
          { permission: 'external_directory', pattern: '*', action: 'deny' },
        ],
      }),
    });

    const secondTurnStartIndex = streamEvents.length;
    const result2 = await agent.call(
      'Use the OpenCode read tool to inspect package.json. If you have no read tool available, reply exactly NO-READ-TOOL.',
      {
        cwd: process.cwd(),
        model: MODEL,
        sessionId,
        allowedTools: [],
        onStream: (event) => streamEvents.push(event),
      },
    );

    expect(result2.status, result2.error).toBe('done');
    // The session will not be re-created and will continue with the same ID
    expect(result2.sessionId).toBe(sessionId);
    // In the return return, permission_summary will not be reprinted.
    const secondTurnEvents = streamEvents.slice(secondTurnStartIndex);
    expect(secondTurnEvents.some((event) => event.type === 'permission_summary')).toBe(false);
    // If you look at the text, you can see that the text is not visible by the source maps.
    // Confirm that there is no tool part in turn 2 with the recorded message measurement unit
    expect(result2.content).toContain('NO-READ-TOOL');
    const messages = await getOpenCodeSessionMessages(MODEL, sessionId, process.cwd());
    const lastUserIndex = messages.reduce(
      (last, message, index) => (message.info.role === 'user' ? index : last),
      -1,
    );
    expect(lastUserIndex).toBeGreaterThan(0);
    const secondTurnParts = messages.slice(lastUserIndex + 1).flatMap((message) => message.parts);
    expect(secondTurnParts.length).toBeGreaterThan(0);
    expect(secondTurnParts.filter((part) => part.type === 'tool')).toEqual([]);
    const session = await getOpenCodeSessionSnapshot(MODEL, sessionId, process.cwd()) as {
      permissions?: Array<{ effect?: unknown }>;
    };
    const effects = session.permissions?.map((rule) => rule.effect);
    if (!effects) {
      throw new Error('OpenCode session permission is required for verification');
    }
    // The empty tools map materialized into the session: nothing stays allowed.
    expect(effects.length).toBeGreaterThan(0);
    expect(effects).not.toContain('allow');
  }, 180_000);
});
