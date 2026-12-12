/**
 * Tests for workflow transitions module (step-based)
 */

import { describe, it, expect } from 'vitest';
import { determineRuleTransition, extractBlockedPrompt } from '../core/workflow/engine/transitions.js';
import { determineNextStepByRules } from '../core/workflow/index.js';
import type { WorkflowStep } from '../core/models/index.js';
import { parseWorkflowRuleCondition } from '../core/models/workflow-rule-condition.js';

function createStepWithRules(
  rules: Array<{
    condition: string;
    next?: string;
    returnValue?: string;
    requiresUserInput?: boolean;
    commandGates?: 'required' | 'skip';
  }>,
): WorkflowStep {
  return {
    name: 'test-step',
    persona: 'test-agent',
    personaDisplayName: 'Test Agent',
    instruction: '{task}',
    passPreviousResponse: false,
    rules: rules.map((r) => ({
      condition: parseWorkflowRuleCondition(r.condition),
      ...(r.next !== undefined ? { next: r.next } : {}),
      ...(r.returnValue !== undefined ? { returnValue: r.returnValue } : {}),
      ...(r.requiresUserInput === true ? { requiresUserInput: true } : {}),
      ...(r.commandGates !== undefined ? { commandGates: r.commandGates } : {}),
    })),
  };
}

describe('determineNextStepByRules', () => {
  it('should return next step for a valid rule index', () => {
    const step = createStepWithRules([
      { condition: 'Clear', next: 'implement' },
      { condition: 'Blocked', next: 'ABORT' },
    ]);

    expect(determineNextStepByRules(step, 0)).toBe('implement');
    expect(determineNextStepByRules(step, 1)).toBe('ABORT');
  });

  it('should return null for out-of-bounds index', () => {
    const step = createStepWithRules([
      { condition: 'Clear', next: 'implement' },
    ]);

    expect(determineNextStepByRules(step, 1)).toBeNull();
    expect(determineNextStepByRules(step, -1)).toBeNull();
    expect(determineNextStepByRules(step, 100)).toBeNull();
  });

  it('should return null when step has no rules', () => {
    const step: WorkflowStep = {
      name: 'test-step',
      persona: 'test-agent',
      personaDisplayName: 'Test Agent',
      instruction: '{task}',
      passPreviousResponse: false,
    };

    expect(determineNextStepByRules(step, 0)).toBeNull();
  });

  it('should handle COMPLETE as the next step', () => {
    const step = createStepWithRules([
      { condition: 'All passed', next: 'COMPLETE' },
    ]);

    expect(determineNextStepByRules(step, 0)).toBe('COMPLETE');
  });

  it('should return null when rule exists but next is undefined', () => {
    // Parallel sub-step rules may omit `next` (optional field)
    const step: WorkflowStep = {
      name: 'sub-step',
      persona: 'test-agent',
      personaDisplayName: 'Test Agent',
      instruction: '{task}',
      passPreviousResponse: false,
      rules: [
        { condition: parseWorkflowRuleCondition('approved') },
        { condition: parseWorkflowRuleCondition('needs_fix') },
      ],
    };

    expect(determineNextStepByRules(step, 0)).toBeNull();
    expect(determineNextStepByRules(step, 1)).toBeNull();
  });

  it('should return logical result for return rules', () => {
    const step: WorkflowStep = {
      name: 'return-step',
      persona: 'test-agent',
      personaDisplayName: 'Test Agent',
      instruction: '{task}',
      passPreviousResponse: false,
      rules: [
        { condition: parseWorkflowRuleCondition('retry'), returnValue: 'retry_plan' },
      ],
    };

    expect(determineRuleTransition(step, 0)).toEqual({
      returnValue: 'retry_plan',
      commandGates: 'required',
    });
    expect(determineNextStepByRules(step, 0)).toBeNull();
  });

  it('should include user input requirement in resolved transition', () => {
    const step = createStepWithRules([
      { condition: 'ask_user', requiresUserInput: true },
    ]);

    expect(determineRuleTransition(step, 0)).toEqual({
      requiresUserInput: true,
      commandGates: 'required',
    });
    expect(determineNextStepByRules(step, 0)).toBeNull();
  });

  it('should resolve the selected rule command gate policy with a required default', () => {
    const step = createStepWithRules([
      { condition: 'approved', next: 'COMPLETE' },
      { condition: 'needs_fix', next: 'fix', commandGates: 'skip' },
    ]);

    expect(determineRuleTransition(step, 0)).toEqual({
      nextStep: 'COMPLETE',
      commandGates: 'required',
    });
    expect(determineRuleTransition(step, 1)).toEqual({
      nextStep: 'fix',
      commandGates: 'skip',
    });
  });
});

describe('extractBlockedPrompt', () => {
  it('extracts the next line after the required information heading', () => {
    const content = 'Process blocked.\n Required Information: Please tell me the environment of the deployment destination';
    expect(extractBlockedPrompt(content)).toBe('Please tell me the environment of the deployment destination');
  });

  it('extracts a question', () => {
    const content = 'Question: Which branch do you want to merge?';
    expect(extractBlockedPrompt(content)).toBe('Which branch do you want to merge?');
  });

  it('extracts a reason', () => {
    const content = 'Reason: Missing permissions';
    expect(extractBlockedPrompt(content)).toBe('Missing permissions');
  });

  it('extracts a request for confirmation', () => {
    const content = 'Confirmation: Can I continue to make this change?';
    expect(extractBlockedPrompt(content)).toBe('Can I continue to make this change?');
  });

  it('recognizes a saved legacy question heading', () => {
    const content = '\u8cea\u554f: Confirm the branch';
    expect(extractBlockedPrompt(content)).toBe('Confirm the branch');
  });

  it('should support full-width colon', () => {
    const content = 'Required information\uFF1AFile path';
    expect(extractBlockedPrompt(content)).toBe('File path');
  });

  it('should return full content when no pattern matches', () => {
    const content = 'Something went wrong and I need help';
    expect(extractBlockedPrompt(content)).toBe('Something went wrong and I need help');
  });

  it('should return first matching pattern when multiple exist', () => {
    const content = 'Question: First question\n Confirmation: Second question';
    expect(extractBlockedPrompt(content)).toBe('First question');
  });
});
