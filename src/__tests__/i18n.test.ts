/**
 * Tests for UI label loader utility (src/shared/i18n/index.ts)
 */

import { describe, it, expect } from 'vitest';
import { getLabel, getLabelObject } from '../shared/i18n/index.js';

describe('getLabel', () => {
  it.each(['syntax', 'tool', 'name', 'readFailed'])('resolves an English skill error label for %s', (code) => {
    const vars: Record<string, string> = code === 'tool'
      ? { tools: 'claude, codex, opencode' }
      : code === 'readFailed'
      ? { reference: 'codex:missing', paths: '/home/test/.agents/skills/missing/SKILL.md\n/home/test/.codex/skills/missing/SKILL.md' }
      : {};
    const label = getLabel(`tui.skills.${code}`, 'en', vars);
    expect(label.trim().length).toBeGreaterThan(0);
    for (const value of Object.values(vars)) expect(label).toContain(value);
    expect(label).not.toMatch(/\{(?:tools|reference|paths)\}/u);
  });

  it('expands the manager, operation and result in every director result notice', () => {
    const values = { managerId: `manager-${'a'.repeat(64)}`, operationId: '11111111-1111-4111-8111-111111111111', message: 'saved result' };
    for (const key of ['director.managerReply', 'director.managerError', 'director.managerInterrupted']) {
      const notice = getLabel(key, 'en', values);
      for (const value of Object.values(values)) expect(notice).toContain(value);
      expect(notice).not.toMatch(/\{(?:managerId|operationId|message)\}/u);
    }
  });

  it('includes the operation ID in a director interruption notice', () => {
    const operationId = '11111111-1111-4111-8111-111111111111';
    const notice = getLabel('manager.conversation.director_interrupted', 'en', { operationId });
    expect(notice).toContain(operationId);
    expect(notice).not.toContain('{operationId}');
    expect(notice.length).toBeGreaterThan(operationId.length);
  });

  it('resolves distinct waiting, extended-thinking and responding labels', () => {
    const labels = ['thinking', 'extendedThinking', 'responding'].map((activity) => getLabel(`tui.ui.${activity}`, 'en'));
    for (const label of labels) {
      expect(label.trim().length).toBeGreaterThan(0);
      expect(label).not.toMatch(/tui\.ui\.|undefined/);
    }
    expect(new Set(labels).size).toBe(3);
  });

  it('returns a label by key (defaults to en)', () => {
    const result = getLabel('interactive.ui.intro');
    expect(result).toBe(getLabel('interactive.ui.intro', 'en'));
  });

  it('returns the /verify command label', () => {
    const result = getLabel('interactive.commands.verify', 'en');
    expect(result).toBeTypeOf('string');
    expect(result.length).toBeGreaterThan(0);
  });

  it('returns the mode-disabled /verify message', () => {
    const result = getLabel('interactive.ui.verifyUnavailable', 'en');
    expect(result).toBeTypeOf('string');
    expect(result.length).toBeGreaterThan(0);
  });

  it('throws for a non-existent key', () => {
    const missingKey = 'nonexistent.key';
    expect(() => getLabel(missingKey)).toThrow(missingKey);
    expect(() => getLabel(missingKey, 'en')).toThrow(`${missingKey} (lang: en)`);
  });

  describe('template variable substitution', () => {
    it('replaces {variableName} placeholders with provided values', () => {
      const result = getLabel('workflow.iterationLimit.maxReached', undefined, {
        currentIteration: '5',
        maxSteps: '10',
      });
      expect(result).toContain('5');
      expect(result).toContain('10');
    });

    it('replaces single variable', () => {
      const result = getLabel('workflow.notifyComplete', undefined, {
        iteration: '3',
      });
      expect(result).toContain('3');
    });
  });
});

describe('getLabelObject', () => {
  it('returns interactive UI text object', () => {
    const result = getLabelObject<{ intro: string }>('interactive.ui', 'en');
    expect(result).toHaveProperty('intro');
  });

  it('throws for a non-existent key', () => {
    const missingKey = 'nonexistent.key';
    expect(() => getLabelObject(missingKey)).toThrow(missingKey);
  });
});
