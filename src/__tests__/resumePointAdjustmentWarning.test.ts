import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkflowResumePoint } from '../core/models/index.js';

const mockWarn = vi.hoisted(() => vi.fn());

vi.mock('../shared/ui/index.js', () => ({
  warn: mockWarn,
}));

import {
  warnIfResumePointAdjusted,
} from '../features/tasks/execute/resumePointAdjustmentWarning.js';

function resumePoint(steps: readonly string[]): WorkflowResumePoint {
  return {
    version: 2,
    stack: steps.map((step, index) => ({
      workflow: index === 0 ? 'root' : `child-${index}`,
      workflow_ref: index === 0 ? 'root' : `child-${index}`,
      step,
      kind: index === 0 ? 'workflow_call' : 'agent',
      occurrence: 1,
      ...(index === 0 ? { call_instance: 1 } : {}),
    })),
    iteration: 4,
    elapsed_ms: 1_000,
    workflow_call_invocations: {},
    workflow_step_participations: {},
  };
}

describe('warnIfResumePointAdjusted', () => {
  beforeEach(() => {
    mockWarn.mockClear();
  });

  it('Warn on trim: extack portstartStep', () => {
    const original = resumePoint(['delegate', 'review']);
    const accepted = {
      ...original,
      stack: original.stack.slice(0, 1),
    };

    warnIfResumePointAdjusted({
      context: 'task_reexecution',
      outputMode: 'terminal',
      workflow: 'root',
      original,
      accepted,
      startStep: 'delegate',
    });

    expect(mockWarn).toHaveBeenCalledWith(
      'Workflow resume point was adjusted for the current workflow: '
      + 'context="task_reexecution", workflow="root", '
      + `originalStack=${JSON.stringify(original.stack)}, `
      + `acceptedStack=${JSON.stringify(accepted.stack)}, `
      + 'startStep="delegate"',
    );
  });

  it('Warn empty recruits stack and crash start', () => {
    const original = resumePoint(['removed-step']);

    warnIfResumePointAdjusted({
      context: 'direct_resume',
      outputMode: 'terminal',
      workflow: 'root',
      original,
      accepted: undefined,
      startStep: 'implement',
    });

    expect(mockWarn).toHaveBeenCalledWith(
      'Workflow resume point was adjusted for the current workflow: '
      + 'context="direct_resume", workflow="root", '
      + `originalStack=${JSON.stringify(original.stack)}, `
      + 'acceptedStack=[], startStep="implement"',
    );
  });

  it('Do not warn if you adopt the same prefix as it is', () => {
    const original = resumePoint(['delegate', 'review']);

    warnIfResumePointAdjusted({
      context: 'direct_resume',
      outputMode: 'terminal',
      workflow: 'root',
      original,
      accepted: original,
      startStep: 'delegate',
    });

    expect(mockWarn).not.toHaveBeenCalled();
  });

  it('If you change the return point in the string, you don’t get UI warnings', () => {
    const original = resumePoint(['delegate', 'review']);

    warnIfResumePointAdjusted({
      context: 'task_reexecution',
      outputMode: 'silent',
      workflow: 'root',
      original,
      accepted: {
        ...original,
        stack: original.stack.slice(0, 1),
      },
      startStep: 'delegate',
    });

    expect(mockWarn).not.toHaveBeenCalled();
  });
});
