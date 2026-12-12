import { describe, expect, it } from 'vitest';
// Module under test: session-key.ts (existing) will gain mcpServerIdentity support.
import { buildSessionKey } from '../core/workflow/session-key.js';
import type { WorkflowStep } from '../core/models/types.js';

/**
 * Content complete (see plan. md):
 * - `MCP-SESSION-ISOLATION` (Requirements 71,72,73,74,75,109)
 *   - efficiency server must be established before the agent/thread/ session starts.
 *   - session/ cache/ pool has been solved differently and does not share MCP server meetings
 *   - Do not include theken/ header/ env solution value in session/ cache/ pop's identification or log
 *   - I'm going to make it clear to you otherwise.
 *   -identity contains a server structure that contains a name and a secret value.
 *
 * Examples:
 *   - session key does not include the MCP assembly
 *   - Allow me to make a change at the time of the assembly.
 *   - Include secret values in identity
 */

function createStep(overrides: Partial<WorkflowStep> = {}): WorkflowStep {
  return {
    name: 'test-step',
    personaDisplayName: 'test',
    edit: false,
    instruction: '',
    passPreviousResponse: true,
    ...overrides,
  } as unknown as WorkflowStep;
}

describe('buildSessionKey with MCP identity (MCP-SESSION-ISOLATION)', () => {
  it('Give two sets with the same persona/ support but different MCP server sets, and then session keys differ (1374)', () => {
    const step = createStep({ persona: 'coder', provider: 'claude' });
    const noMcp = buildSessionKey(step, { provider: 'claude' });
    const withMcp = buildSessionKey(step, { provider: 'claude', mcpServerIdentity: 'common:stdio' });
    expect(noMcp).not.toBe(withMcp);
  });

  it('Given two steps with different MCP server sets, Then session keys differ for each set', () => {
    const step = createStep({ persona: 'coder', provider: 'claude' });
    const setA = buildSessionKey(step, { provider: 'claude', mcpServerIdentity: 'common:stdio' });
    const setB = buildSessionKey(step, { provider: 'claude', mcpServerIdentity: 'common:stdio,github:http' });
    expect(setA).not.toBe(setB);
  });

  it('Given two steps with the same MCP server set in different order, Then session keys are equal (identity is order-independent)', () => {
    const step = createStep({ persona: 'coder', provider: 'claude' });
    const setA = buildSessionKey(step, { provider: 'claude', mcpServerIdentity: 'common:stdio,github:http' });
    const setB = buildSessionKey(step, { provider: 'claude', mcpServerIdentity: 'github:http,common:stdio' });
    // Identity is a sorted/normalized representation; order does not change the key.
    expect(setA).toBe(setB);
  });

  it('Give a session key with MCP integrity, Then the key doesn’t contain empty / header / env reserved values (reques 75)', () => {
    const step = createStep({ persona: 'coder', provider: 'claude' });
    // The identity may include non-secret server structure, but never secrets.
    const key = buildSessionKey(step, { provider: 'claude', mcpServerIdentity: 'common:stdio' });
    expect(key).not.toContain('Bearer');
    expect(key).not.toContain('secret');
    expect(key).not.toContain('token');
  });

  it('Given a session key with the same transport but different server name, Then keys differ', () => {
    const step = createStep({ persona: 'coder', provider: 'claude' });
    const a = buildSessionKey(step, { provider: 'claude', mcpServerIdentity: 'common:stdio' });
    const b = buildSessionKey(step, { provider: 'claude', mcpServerIdentity: 'other:stdio' });
    expect(a).not.toBe(b);
  });

  it('Given the same server name but different transport, Then keys differ', () => {
    const step = createStep({ persona: 'coder', provider: 'claude' });
    const stdio = buildSessionKey(step, { provider: 'claude', mcpServerIdentity: 'common:stdio' });
    const http = buildSessionKey(step, { provider: 'claude', mcpServerIdentity: 'common:http' });
    expect(stdio).not.toBe(http);
  });

  it('Given canonical identities with comma-containing arguments, Then their structure is not split', () => {
    const step = createStep({ persona: 'coder', provider: 'claude' });
    const setA = '[\"common\",{\"type\":\"stdio\",\"command\":\"node\",\"args\":[\"--value\",\"a,b\"]}]';
    const setB = '[\"common\",{\"type\":\"stdio\",\"command\":\"node\",\"args\":[\"--value\",\"a,c\"]}]';
    expect(buildSessionKey(step, { provider: 'claude', mcpServerIdentity: setA }))
      .not.toBe(buildSessionKey(step, { provider: 'claude', mcpServerIdentity: setB }));
  });

  it('Given an empty MCP identity, Then the session key equals the key without MCP (treated as MCP-disabled)', () => {
    const step = createStep({ persona: 'coder', provider: 'claude' });
    const withoutMcp = buildSessionKey(step, { provider: 'claude' });
    const emptyMcp = buildSessionKey(step, { provider: 'claude', mcpServerIdentity: '' });
    expect(emptyMcp).toBe(withoutMcp);
  });

  it('Given a session key, Then MCP identity is appended after provider and model so legacy keys are still distinct', () => {
    const step = createStep({ persona: 'coder', provider: 'claude', model: 'sonnet' });
    const key = buildSessionKey(step, { provider: 'claude', model: 'sonnet', mcpServerIdentity: 'common:stdio' });
    // Legacy key without MCP must still be a distinct prefix so resume detection works.
    const legacyKey = JSON.stringify(['coder', 'claude-sdk', 'sonnet']);
    expect(key).not.toBe(legacyKey);
    // The legacy tuple must still be parseable from the key (key extends it).
    expect(key).toContain(legacyKey.slice(0, -1));
  });
});
