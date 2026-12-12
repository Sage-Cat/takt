import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  OPENCODE_GUARD_REGISTRY,
  resolveOpenCodeGuardProfile,
  resolveOpenCodeGuardSuite,
  type OpenCodeGuardDescriptor,
  type OpenCodeGuardEvaluation,
} from '../infra/opencode/guards/index.js';
import {
  createToolGuardRecoveryState,
  markToolGuardCorrectionPending,
  markToolGuardFreshSessionUsed,
  resolveToolGuardRecoveryAction,
  shouldIssueToolGuardCorrection,
} from '../infra/opencode/tool-guard.js';
import {
  OPENCODE_STREAM_EVENT_LIMIT,
  type OpenCodeStreamEvent,
} from '../infra/opencode/OpenCodeStreamHandler.js';
import {
  computeToolInputHash,
  computeToolResultHash,
} from '../infra/opencode/tool-call-tuple.js';
import { readOpenCodeToolPart } from '../infra/opencode/guards/tool-events.js';
import { ExactLoopGuard } from '../infra/opencode/guards/integrity-guards.js';
import { STALE_IN_FLIGHT_TOOL_FACTOR } from '../infra/opencode/guards/time-guards.js';
import { buildToolGuardCorrectionPrompt } from '../infra/opencode/tool-guard.js';

const DEPRECATED_ENV_KEYS = [
  'TAKT_OPENCODE_TOOL_ERROR_BUDGET',
  'TAKT_OPENCODE_TOOL_SIGNATURE_ABSOLUTE',
  'TAKT_OPENCODE_TOOL_SIGNATURE_REPEATS',
  'TAKT_OPENCODE_TOOL_SUCCESS_REPEATS',
  'TAKT_OPENCODE_TOOL_RESULT_STAGNATION_REPEATS',
] as const;

const ENV_KEYS = [
  'TAKT_OPENCODE_MESSAGE_CYCLE_BUDGET',
  'TAKT_OPENCODE_TOOL_ERROR_CONSECUTIVE',
  'TAKT_OPENCODE_TOOL_ERROR_WINDOW',
  'TAKT_OPENCODE_TOOL_ERROR_WINDOW_RATE',
  ...DEPRECATED_ENV_KEYS,
  'TAKT_OPENCODE_STREAM_EVENT_LIMIT',
] as const;

afterEach(() => {
  vi.useRealTimers();
  for (const key of ENV_KEYS) delete process.env[key];
});

function completedTool(
  callId: string,
  input: Record<string, unknown>,
  output: string,
  options: { tool?: string; exit?: number | null } = {},
): OpenCodeStreamEvent {
  return {
    type: 'message.part.updated',
    properties: {
      part: {
        id: `part-${callId}`,
        sessionID: 'session-1',
        type: 'tool',
        callID: callId,
        tool: options.tool ?? 'read',
        state: {
          status: 'completed',
          input,
          output,
          title: options.tool ?? 'read',
          ...(Object.prototype.hasOwnProperty.call(options, 'exit')
            ? { metadata: { exit: options.exit } }
            : {}),
        },
      },
    },
  };
}

function expectExactRepeatFailure(evaluation: OpenCodeGuardEvaluation | undefined) {
  const failure = evaluation?.recoveryFailure;
  if (failure?.kind !== 'exact_repeat_loop') {
    throw new Error('Expected an exact_repeat_loop recovery failure');
  }
  return failure;
}

function errorTool(
  callId: string,
  tool: string,
  error: string,
  input: Record<string, unknown> = {},
): OpenCodeStreamEvent {
  return {
    type: 'message.part.updated',
    properties: {
      part: {
        id: `part-${callId}`,
        sessionID: 'session-1',
        type: 'tool',
        callID: callId,
        tool,
        state: { status: 'error', input, error },
      },
    },
  };
}

function runningTool(
  callId: string,
  input: Record<string, unknown>,
  tool = 'bash',
): OpenCodeStreamEvent {
  return {
    type: 'message.part.updated',
    properties: {
      part: {
        id: `part-${callId}`,
        sessionID: 'session-1',
        type: 'tool',
        callID: callId,
        tool,
        state: { status: 'running', input, title: tool },
      },
    },
  };
}

function completedMessage(id: string, sessionID = 'session-1'): OpenCodeStreamEvent {
  return {
    type: 'message.updated',
    properties: {
      info: {
        id,
        sessionID,
        role: 'assistant',
        time: { completed: 1 },
      },
    },
  } as OpenCodeStreamEvent;
}

describe('OpenCode guard registry / Strategy', () => {
  it('I’m going to sign up for the 10 guards as they were designed', () => {
    expect(OPENCODE_GUARD_REGISTRY.map(({ id, layer, mandatory }) => ({ id, layer, mandatory }))).toEqual([
      { id: 'text-volume', layer: 'resource', mandatory: true },
      { id: 'reasoning-volume', layer: 'resource', mandatory: true },
      { id: 'event-count', layer: 'resource', mandatory: true },
      { id: 'tracked-ids', layer: 'resource', mandatory: true },
      { id: 'inactivity-timeout', layer: 'time', mandatory: true },
      { id: 'exact-loop', layer: 'integrity', mandatory: true },
      { id: 'consecutive-errors', layer: 'heuristic', mandatory: false },
      { id: 'cycle-budget', layer: 'heuristic', mandatory: false },
      { id: 'exact-repeat-streak', layer: 'heuristic', mandatory: false },
    ]);
  });

  it('So let’s go back and see what we can do', () => {
    const standard = resolveOpenCodeGuardSuite(undefined, 'opencode/big-pickle');
    const minimal = resolveOpenCodeGuardSuite({ profile: 'minimal' }, 'opencode/big-pickle');

    expect(standard.enabledGuardIds).toEqual(OPENCODE_GUARD_REGISTRY.map((guard) => guard.id));
    expect(minimal.enabledGuardIds).toEqual(
      OPENCODE_GUARD_REGISTRY.filter((guard) => guard.mandatory).map((guard) => guard.id),
    );
    expect(minimal.enabledGuardIds).toContain('inactivity-timeout');
    expect(minimal.enabledGuardIds).toContain('exact-loop');
  });

  it('%1000 is set', () => {
    expect(OPENCODE_STREAM_EVENT_LIMIT).toBe(500_000);
    expect(resolveOpenCodeGuardSuite(undefined, 'opencode/big-pickle').policy.streamEventLimit)
      .toBe(500_000);
  });

  it('If you do not want to do that, then you can use the function call to get the value of the value of the value of the list', () => {
    const suite = resolveOpenCodeGuardSuite({ profile: 'minimal', eventLimit: 2 }, 'opencode/big-pickle');
    const deltaEvent = {
      type: 'message.part.delta',
      properties: {
        sessionID: 'session-1',
        partID: 'text-1',
        field: 'text',
        delta: 'x',
        guardPartType: 'text',
      },
    } as OpenCodeStreamEvent;
    const updatedEvent = {
      type: 'message.part.updated',
      properties: {
        part: { id: 'text-1', sessionID: 'session-1', type: 'text', text: 'x' },
      },
    } as OpenCodeStreamEvent;

    expect(suite.onEvent(deltaEvent).failure).toBeUndefined();
    expect(suite.onEvent(updatedEvent).failure).toBeUndefined();
    expect(suite.onEvent(completedMessage('message-1')).failure).toBeUndefined();
    expect(suite.onEvent(completedMessage('message-2')).failure).toBeUndefined();
    expect(suite.onEvent(completedMessage('message-3')).failure).toMatchObject({
      guardId: 'event-count',
      verdict: { reason: 'OpenCode stream tracking limit exceeded: event_count' },
    });
  });

  it('TAKT_OPENCODE_STREAM_EVENT_LIMIT overwrite guard settings', () => {
    process.env.TAKT_OPENCODE_STREAM_EVENT_LIMIT = '3';

    const suite = resolveOpenCodeGuardSuite({ eventLimit: 2 }, 'opencode/big-pickle');

    expect(suite.policy.streamEventLimit).toBe(3);
    expect(suite.onEvent(completedMessage('message-1')).failure).toBeUndefined();
    expect(suite.onEvent(completedMessage('message-2')).failure).toBeUndefined();
    expect(suite.onEvent(completedMessage('message-3')).failure).toBeUndefined();
    expect(suite.onEvent(completedMessage('message-4')).failure).toMatchObject({
      guardId: 'event-count',
    });
  });

  it.each([0, 1.5, -5])('guards.eventLimit Default %s  fail-fast  reject ', (invalid) => {
    expect(() => resolveOpenCodeGuardSuite({ eventLimit: invalid }, 'opencode/big-pickle'))
      .toThrow('OpenCode event limit must be a positive integer');
  });

  it.each(['0', '1.5', '-5', 'abc'])(
    'TAKT_OPENCODE_STREAM_EVENT_LIMIT Default %s to default fallback ',
    (invalid) => {
      process.env.TAKT_OPENCODE_STREAM_EVENT_LIMIT = invalid;

      expect(resolveOpenCodeGuardSuite(undefined, 'opencode/big-pickle').policy.streamEventLimit)
        .toBe(OPENCODE_STREAM_EVENT_LIMIT);
    },
  );

  it('Mandator guard cannot be disabled with a minimal, unknown profile file configuration key', () => {
    const minimal = resolveOpenCodeGuardSuite({ profile: 'minimal' }, 'opencode/model');
    expect(minimal.enabledGuardIds).toEqual(expect.arrayContaining(
      OPENCODE_GUARD_REGISTRY.filter((guard) => guard.mandatory).map((guard) => guard.id),
    ));
    expect(() => resolveOpenCodeGuardSuite(
      { profile: 'disabled' as never },
      'opencode/model',
    )).toThrow('Unknown OpenCode guard profile: disabled');
    expect(() => resolveOpenCodeGuardSuite(
      undefined,
      'opencode/model',
      [],
    )).toThrow('attempted to remove a mandatory guard');
  });

  it('We’re going to do this in a different way', () => {
    const guards = {
      profile: 'minimal' as const,
      modelProfiles: {
        'opencode/*': 'standard' as const,
        'opencode/big-pickle': 'minimal' as const,
        'lmstudio/model+v1': 'standard' as const,
      },
    };

    expect(resolveOpenCodeGuardProfile(guards, 'opencode/big-pickle')).toBe('standard');
    expect(resolveOpenCodeGuardProfile(guards, 'lmstudio/model+v1')).toBe('standard');
    expect(resolveOpenCodeGuardProfile(guards, 'lmstudio/model-v1')).toBe('minimal');
    expect(resolveOpenCodeGuardProfile(guards, 'ollama/qwen')).toBe('minimal');
  });
});

describe('OpenCode guard suite', () => {
  it('Stop complete matches of terminal tool in a row of 12', () => {
    const suite = resolveOpenCodeGuardSuite(undefined, 'opencode/big-pickle');
    for (let index = 1; index < 12; index += 1) {
      expect(suite.onEvent(completedTool(`call-${index}`, { filePath: 'a.ts' }, 'same')).failure).toBeUndefined();
    }
    expect(suite.onEvent(completedTool('call-12', { filePath: 'a.ts' }, 'same')).failure).toMatchObject({
      guardId: 'exact-repeat-streak',
    });
  });

  it('exact repeat streak In the event of fire recoveryFailure Let’s go exact_repeat_loop I’ll show you', () => {
    const suite = resolveOpenCodeGuardSuite(undefined, 'opencode/big-pickle');
    for (let index = 1; index < 12; index += 1) {
      expect(suite.onEvent(completedTool(`call-${index}`, { filePath: 'a.ts' }, 'same')).failure).toBeUndefined();
    }
    const failure = suite.onEvent(completedTool('call-12', { filePath: 'a.ts' }, 'same')).failure;
    expect(failure).toMatchObject({
      guardId: 'exact-repeat-streak',
      recoveryFailure: {
        kind: 'exact_repeat_loop',
        tool: 'read',
      },
    });
    expect(expectExactRepeatFailure(failure?.guardId === 'exact-repeat-streak' ? failure : undefined).fingerprint)
      .toMatch(/^exact_repeat:[0-9a-f]{64}$/);
  });

  it('Exact_repeat_loop produces a one session correction prompt', () => {
    const prompt = buildToolGuardCorrectionPrompt(
      {
        kind: 'exact_repeat_loop',
        tool: 'todowrite',
        fingerprint: 'exact_repeat:todowrite',
        message: 'streak',
      },
      undefined,
    );
    expect(prompt).toContain('"todowrite"');
    expect(prompt.toLowerCase()).toContain('do not call');
    expect(prompt.toLowerCase()).toContain('final response');
    expect(prompt.toLowerCase()).not.toContain('already done');
  });

  it('In fact, stream streams can’t be carried across borders', () => {
    const suite = resolveOpenCodeGuardSuite(undefined, 'opencode/big-pickle');
    suite.startAttempt(() => undefined);
    for (let index = 1; index < 12; index += 1) {
      expect(suite.onEvent(completedTool(`first-${index}`, { filePath: 'a.ts' }, 'same')).failure)
        .toBeUndefined();
    }
    suite.stopAttempt();

    suite.startAttempt(() => undefined);
    expect(suite.onEvent(completedTool('second-1', { filePath: 'a.ts' }, 'same')).failure)
      .toBeUndefined();
    suite.stopAttempt();
  });

  it('The correct belling resets the full match stream', () => {
    const suite = resolveOpenCodeGuardSuite(undefined, 'opencode/big-pickle');
    for (let index = 0; index < 20; index += 1) {
      expect(suite.onEvent(completedTool(`call-${index}`, { command: 'status' }, `result-${index}`)).failure).toBeUndefined();
    }
  });

  it('Ignore the same terminal resuscitation, and inconclusive terminal is converted into protrico normal', () => {
    const suite = resolveOpenCodeGuardSuite(undefined, 'opencode/big-pickle');
    const first = completedTool('call-1', { filePath: 'a.ts' }, 'first');
    expect(suite.onEvent(first).failure).toBeUndefined();
    expect(suite.onEvent(first).anomalies).toEqual([]);

    const contradictory = suite.onEvent(completedTool('call-1', { filePath: 'a.ts' }, 'second'));
    expect(contradictory.failure).toBeUndefined();
    expect(contradictory.anomalies).toMatchObject([{ guardId: 'tool-protocol' }]);
  });

  it('Tomstone matches the received tool name perfectly and separates it from the key', () => {
    const suite = resolveOpenCodeGuardSuite(undefined, 'opencode/big-pickle');
    expect(suite.onEvent(completedTool('call-name', {}, 'same', { tool: 'read' })).anomalies).toEqual([]);
    expect(suite.onEvent(completedTool('call-name', {}, 'same', { tool: ' READ ' })).anomalies)
      .toMatchObject([{ guardId: 'tool-protocol' }]);
  });

  it('Canonic hash does not depend on object key order', () => {
    expect(computeToolInputHash({ b: 2, a: 1 })).toBe(computeToolInputHash({ a: 1, b: 2 }));
    expect(computeToolInputHash('same')).not.toBe(computeToolResultHash('same'));
  });

  it('In other words, we’re going to have to make sure that we’re not doing anything wrong', () => {
    const suite = resolveOpenCodeGuardSuite(undefined, 'opencode/big-pickle');
    const input: Record<string, unknown> = {};
    input.self = input;
    for (let index = 0; index < 20; index += 1) {
      expect(suite.onEvent(completedTool(`call-${index}`, input, 'same')).failure).toBeUndefined();
    }
  });

  it('cycle  messageID Successfully eliminated duplicates callID  terminal Reset by', () => {
    process.env.TAKT_OPENCODE_MESSAGE_CYCLE_BUDGET = '3';
    const suite = resolveOpenCodeGuardSuite(undefined, 'opencode/big-pickle');
    expect(suite.onEvent(completedMessage('message-1')).failure).toBeUndefined();
    expect(suite.onEvent(completedMessage('message-1')).failure).toBeUndefined();
    expect(suite.onEvent(completedMessage('message-2')).failure).toBeUndefined();
    expect(suite.onEvent(completedTool('call-success', {}, 'ok')).failure).toBeUndefined();
    expect(suite.onEvent(completedMessage('message-3')).failure).toBeUndefined();
    expect(suite.onEvent(completedMessage('message-4')).failure).toBeUndefined();
    expect(suite.onEvent(completedMessage('message-5')).failure).toMatchObject({ guardId: 'cycle-budget' });
  });

  it('silebudget can’t be carried across the border', () => {
    process.env.TAKT_OPENCODE_MESSAGE_CYCLE_BUDGET = '3';
    const suite = resolveOpenCodeGuardSuite(undefined, 'opencode/big-pickle');
    suite.startAttempt(() => undefined);
    expect(suite.onEvent(completedMessage('first-1')).failure).toBeUndefined();
    expect(suite.onEvent(completedMessage('first-2')).failure).toBeUndefined();
    suite.stopAttempt();

    suite.startAttempt(() => undefined);
    expect(suite.onEvent(completedMessage('second-1')).failure).toBeUndefined();
    expect(suite.onEvent(completedMessage('second-2')).failure).toBeUndefined();
    expect(suite.onEvent(completedMessage('second-3')).failure).toMatchObject({ guardId: 'cycle-budget' });
    suite.stopAttempt();
  });

  it('string locale is still valid and returns pattern failure for connection', () => {
    const suite = resolveOpenCodeGuardSuite({ profile: 'minimal' }, 'opencode/big-pickle');
    const message = "Model tried to call unavailable tool 'run'";
    expect(suite.onEvent(errorTool('call-1', 'run', message)).failure).toBeUndefined();
    const failure = suite.onEvent(errorTool('call-2', 'run', message)).failure;
    expect(failure).toMatchObject({
      guardId: 'exact-loop',
      recoveryFailure: { kind: 'unavailable_tool_loop', tool: 'run' },
    });
  });

  it('strict loop Observed callID  attempt Discard in the boundary', () => {
    const policy = resolveOpenCodeGuardSuite(undefined, 'opencode/big-pickle').policy;
    const guard = new ExactLoopGuard(policy);
    const message = "Model tried to call unavailable tool 'run'";

    guard.start('attempt');
    expect(guard.onEvent(errorTool('shared-call', 'run', message))).toBeUndefined();
    guard.start('attempt');
    expect(guard.onEvent(errorTool('shared-call', 'run', message))).toBeUndefined();
    expect(guard.onEvent(errorTool('next-call', 'run', message))).toMatchObject({
      action: 'fail',
      reason: expect.stringContaining('unavailable tool loop'),
    });
  });

  it('Consecive-errors will be fired with standar, not selected by miminimal', () => {
    process.env.TAKT_OPENCODE_TOOL_ERROR_CONSECUTIVE = '3';
    process.env.TAKT_OPENCODE_TOOL_ERROR_WINDOW = '20';
    const standard = resolveOpenCodeGuardSuite(undefined, 'opencode/big-pickle');
    const minimal = resolveOpenCodeGuardSuite({ profile: 'minimal' }, 'opencode/big-pickle');
    for (let index = 1; index <= 2; index += 1) {
      expect(standard.onEvent(errorTool(`s-${index}`, `tool-${index}`, `failure-${index}`)).failure).toBeUndefined();
      expect(minimal.onEvent(errorTool(`m-${index}`, `tool-${index}`, `failure-${index}`)).failure).toBeUndefined();
    }
    expect(standard.onEvent(errorTool('s-3', 'tool-3', 'failure-3')).failure).toMatchObject({
      guardId: 'consecutive-errors',
    });
    expect(minimal.onEvent(errorTool('m-3', 'tool-3', 'failure-3')).failure).toBeUndefined();
  });

  it('Updates unresponsive when creating and attenuate', () => {
    vi.useFakeTimers();
    const suite = resolveOpenCodeGuardSuite({ callTimeoutMs: 60_000 }, 'opencode/big-pickle');
    const failures: string[] = [];
    suite.startCall((failure) => failures.push(failure.guardId));
    vi.advanceTimersByTime(40_000);
    suite.onEvent(runningTool('call-1', { command: 'npm test' }));
    vi.advanceTimersByTime(40_000);
    suite.startAttempt((failure) => failures.push(failure.guardId));
    vi.advanceTimersByTime(59_999);
    expect(failures).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(failures).toEqual(['inactivity-timeout']);
    suite.stopAttempt();
    suite.stopCall();
  });

  it('Shorten the first indent time limit for the model solution only', () => {
    vi.useFakeTimers();
    const suite = resolveOpenCodeGuardSuite({ callTimeoutMs: 60_000 }, 'opencode/big-pickle', undefined, 20_000);
    const failures: string[] = [];
    suite.startCall((failure) => failures.push(failure.guardId));
    suite.startAttempt((failure) => failures.push(failure.guardId));

    vi.advanceTimersByTime(19_999);
    expect(failures).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(failures).toEqual(['inactivity-timeout']);
    expect(suite.getCallFailure()?.verdict.reason).toContain('Part timeout after 60000ms');
    suite.stopAttempt();
    suite.stopCall();
  });

  it('id watchdog is already invalid and does not finish silent att', () => {
    vi.useFakeTimers();
    const suite = resolveOpenCodeGuardSuite(undefined, 'opencode/big-pickle');
    const failures: string[] = [];
    expect(suite.enabledGuardIds).not.toContain('idle-timeout');
    suite.startAttempt((failure) => failures.push(failure.guardId));

    suite.onEvent(runningTool('call-1', { command: 'npm run test:it' }));
    vi.advanceTimersByTime(10 * 60_000);
    expect(failures).toEqual([]);
    suite.stopAttempt();
  });

  it('When an event is not answered after the last event, invention timeout will start', () => {
    vi.useFakeTimers();
    const suite = resolveOpenCodeGuardSuite({ callTimeoutMs: 60_000 }, 'opencode/big-pickle');
    const failures: string[] = [];
    suite.startCall((failure) => failures.push(failure.guardId));
    suite.startAttempt((failure) => failures.push(failure.guardId));

    suite.onEvent(runningTool('call-1', { command: 'npm run test:it' }));
    vi.advanceTimersByTime(2 * 60_000);
    expect(failures).toEqual([]);
    suite.onEvent(completedTool(
      'call-1',
      { command: 'npm run test:it' },
      'tests passed',
      { tool: 'bash', exit: 0 },
    ));
    vi.advanceTimersByTime(59_999);
    expect(failures).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(failures).toEqual(['inactivity-timeout']);
    expect(suite.getCallFailure()).toMatchObject({ guardId: 'inactivity-timeout' });
    suite.stopAttempt();
    suite.stopCall();
  });

  it('The end event missing in-light tor will be set to PATH_TIMOUT at the top limit', () => {
    vi.useFakeTimers();
    const callTimeoutMs = 60_000;
    const suite = resolveOpenCodeGuardSuite({ callTimeoutMs }, 'opencode/big-pickle');
    const failures: string[] = [];
    suite.startCall((failure) => failures.push(failure.guardId));
    suite.startAttempt((failure) => failures.push(failure.guardId));

    suite.onEvent(runningTool('call-1', { command: 'npm run test:it' }));
    vi.advanceTimersByTime(callTimeoutMs * STALE_IN_FLIGHT_TOOL_FACTOR - 1);
    expect(failures).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(failures).toEqual(['inactivity-timeout']);
    expect(suite.getCallFailure()?.verdict.reason).toContain('Part timeout');
    suite.stopAttempt();
    suite.stopCall();
  });

  it.each([
    ['object No part', undefined],
    ['null  part', null],
    ['Strings part', 'tool'],
    ['state I’ll miss it tool part', { type: 'tool', tool: 'bash', callID: 'call-1' }],
    ['state  null  tool part', { type: 'tool', tool: 'bash', callID: 'call-1', state: null }],
    ['status I’ll miss it tool part', {
      type: 'tool',
      tool: 'bash',
      callID: 'call-1',
      state: { input: {} },
    }],
    ['tool Name missing tool part', {
      type: 'tool',
      callID: 'call-1',
      state: { status: 'running', input: {} },
    }],
    ['Missing Call Identifier tool part', {
      type: 'tool',
      tool: 'bash',
      state: { status: 'running', input: {} },
    }],
    ['sessionID  string No tool part', {
      type: 'tool',
      tool: 'bash',
      callID: 'call-1',
      sessionID: 42,
      state: { status: 'running', input: {} },
    }],
  ])('%s  tool part Not read as', (_label, part) => {
    const event = {
      type: 'message.part.updated',
      properties: { sessionID: 'session-1', part },
    } as OpenCodeStreamEvent;

    expect(readOpenCodeToolPart(event)).toBeUndefined();
  });

  it.each([undefined, null, 'properties'])(
    'properties  object No message.part.updated ignore (%s)',
    (properties) => {
      const event = { type: 'message.part.updated', properties } as unknown as OpenCodeStreamEvent;

      expect(readOpenCodeToolPart(event)).toBeUndefined();
    },
  );

  it('sessionID I’ll miss it tool part  call Identify within, so you can read', () => {
    const event = {
      type: 'message.part.updated',
      properties: {
        sessionID: 'session-1',
        part: { type: 'tool', tool: 'bash', callID: 'call-1', state: { status: 'running', input: {} } },
      },
    } as OpenCodeStreamEvent;

    expect(readOpenCodeToolPart(event)).toMatchObject({ callID: 'call-1' });
  });

  it('I’ve got all the fields I need. I can read the parts', () => {
    expect(readOpenCodeToolPart(runningTool('call-1', { command: 'ls' })))
      .toMatchObject({ type: 'tool', tool: 'bash', callID: 'call-1' });
  });

  it('The new call dedline gun will be part of a common application contract just by register registration', () => {
    const additionalTimeGuard: OpenCodeGuardDescriptor = {
      id: 'registry-only-deadline',
      layer: 'time',
      mandatory: true,
      create: () => ({
        id: 'registry-only-deadline',
        layer: 'time',
        start: (scope, onVerdict) => {
          if (scope !== 'call') return;
          onVerdict({
            action: 'fail',
            reason: 'registered deadline reached',
            abortKind: 'deadline',
          });
        },
      }),
    };
    const suite = resolveOpenCodeGuardSuite(
      undefined,
      'opencode/big-pickle',
      [...OPENCODE_GUARD_REGISTRY, additionalTimeGuard],
    );
    const abortController = new AbortController();

    suite.startCall((failure) => {
      if (failure.verdict.abortKind !== undefined) {
        abortController.abort(new Error(failure.verdict.reason));
      }
    });

    expect(suite.enabledGuardIds).toContain('registry-only-deadline');
    expect(suite.getCallFailure()).toMatchObject({
      guardId: 'registry-only-deadline',
      verdict: { abortKind: 'deadline' },
    });
    expect(abortController.signal.aborted).toBe(true);
    expect(abortController.signal.reason).toEqual(new Error('registered deadline reached'));
    suite.stopCall();
  });

  it('The reason is to accept the upper bound and fail with +1 byte', () => {
    const suite = resolveOpenCodeGuardSuite(undefined, 'opencode/big-pickle');
    const reasoningEvent = (delta: string): OpenCodeStreamEvent => ({
      type: 'message.part.delta',
      properties: {
        sessionID: 'session-1',
        partID: 'reasoning-1',
        field: 'text',
        delta,
        guardPartType: 'reasoning',
      },
    } as OpenCodeStreamEvent);

    expect(suite.onEvent(reasoningEvent('x'.repeat(4 * 1024 * 1024))).failure).toBeUndefined();
    expect(suite.onEvent(reasoningEvent('x')).failure).toMatchObject({ guardId: 'reasoning-volume' });
  });

  it.each(['text', 'reasoning'] as const)(
    '%s volume guard I’m the same snapshot Don’t charge resending as new output',
    (partType) => {
      const suite = resolveOpenCodeGuardSuite({
        profile: 'minimal',
        textByteLimit: 5,
        reasoningByteLimit: 5,
      }, 'opencode/big-pickle');
      const snapshot = (text: string): OpenCodeStreamEvent => ({
        type: 'message.part.updated',
        properties: {
          part: { id: `${partType}-1`, sessionID: 'session-1', type: partType, text },
        },
      } as OpenCodeStreamEvent);

      expect(suite.onEvent(snapshot('12345')).failure).toBeUndefined();
      expect(suite.onEvent(snapshot('12345')).failure).toBeUndefined();
      expect(suite.onEvent(snapshot('123456')).failure).toMatchObject({
        guardId: `${partType}-volume`,
      });
    },
  );

  it('Unforgived tool guard env ignores values and warns only once for each variable', () => {
    const deprecated = DEPRECATED_ENV_KEYS;
    for (const key of deprecated) process.env[key] = '1';
    const emitWarning = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);

    resolveOpenCodeGuardSuite(undefined, 'opencode/model-1');
    resolveOpenCodeGuardSuite(undefined, 'opencode/model-2');

    expect(emitWarning).toHaveBeenCalledTimes(deprecated.length);
    for (const key of deprecated) {
      expect(emitWarning).toHaveBeenCalledWith(
        expect.stringContaining(key),
        expect.objectContaining({ code: 'TAKT_DEPRECATED_OPENCODE_GUARD_ENV' }),
      );
    }
    emitWarning.mockRestore();
  });
});

describe('ToolGuardRecoveryState', () => {
  it('Share the correction budget between species and do not reprint the same print', () => {
    let state = createToolGuardRecoveryState(2);
    expect(shouldIssueToolGuardCorrection(state, 'unavailable:run')).toBe(true);
    state = markToolGuardCorrectionPending(state, 'session-1', 'unavailable:run', 'Use a valid tool.');
    expect(shouldIssueToolGuardCorrection(state, 'unavailable:run')).toBe(false);
    expect(shouldIssueToolGuardCorrection(state, 'invalid:read')).toBe(true);
    state = markToolGuardCorrectionPending(state, 'session-1', 'invalid:read', 'Use valid arguments.');
    expect(shouldIssueToolGuardCorrection(state, 'edit:signature')).toBe(false);
  });

  it('TRUE_repeat_loop is used once for correction', () => {
    // attempt-runner Same as resolveToolGuardRecoveryAction Verify recovery paths with
    const correctionLimit = 2;
    let state = createToolGuardRecoveryState(correctionLimit);

    // (1) Accept identical loop print as a correction
    const fingerprintA = 'exact_repeat:abc123';
    expect(resolveToolGuardRecoveryAction(state, fingerprintA)).toBe('correction');
    expect(state.freshSessionUsed).toBe(false);
    state = markToolGuardCorrectionPending(state, 'session-1', fingerprintA, 'Stop repeating.');
    expect(state.correctionsUsed).toBe(1);
    expect(state.correctedFingerprints).toContain(fingerprintA);
    expect(state.freshSessionUsed).toBe(false);

    // 2) The same print will not be re-renewed.
    expect(resolveToolGuardRecoveryAction(state, fingerprintA)).toBe('fresh_session');

    // (3) Use freesh session once. - Freesh session is no longer available after use.
    state = markToolGuardFreshSessionUsed(state, 'exact_repeat_loop');
    expect(state.freshSessionUsed).toBe(true);
    expect(state.freshReason).toBe('exact_repeat_loop');
    expect(state.pendingCorrection).toBeUndefined();

    // (4) After the fresh session, there's no longer time to recover.
    //    Make sure it's not missing, even if it's another print.
    expect(resolveToolGuardRecoveryAction(state, fingerprintA)).toBe('fail');
    expect(resolveToolGuardRecoveryAction(state, 'exact_repeat:other')).toBe('fail');
  });

  it('If you’re using the output_repet_loop function, then the output_findprint is output.key', () => {
    const suite = resolveOpenCodeGuardSuite(undefined, 'opencode/big-pickle');

    // Input A streak 12 ignition reaches → recoveryFailure Getting Out
    for (let index = 1; index < 12; index += 1) {
      expect(suite.onEvent(completedTool(`a-${index}`, { filePath: 'a.ts' }, 'same')).failure).toBeUndefined();
    }
    const failureA = suite.onEvent(completedTool('a-12', { filePath: 'a.ts' }, 'same')).failure;
    const fingerprintA = expectExactRepeatFailure(failureA).fingerprint;
    expect(typeof fingerprintA).toBe('string');
    expect(fingerprintA).toMatch(/^exact_repeat:[0-9a-f]{64}$/);

    // ( even if it starts again with the same input, print is modified and does not re-recursion)
    const failureA2 = suite.onEvent(completedTool('a-13', { filePath: 'a.ts' }, 'same')).failure;
    expect(expectExactRepeatFailure(failureA2).fingerprint).toBe(fingerprintA);

    // So, if you're going to do this, you're going to have to do a different type of input, but you're going to have to print out.
    for (let index = 1; index < 12; index += 1) {
      expect(suite.onEvent(completedTool(`b-${index}`, { filePath: 'b.ts' }, 'same')).failure).toBeUndefined();
    }
    const failureB = suite.onEvent(completedTool('b-12', { filePath: 'b.ts' }, 'same')).failure;
    const fingerprintB = expectExactRepeatFailure(failureB).fingerprint;
    expect(fingerprintB).toMatch(/^exact_repeat:[0-9a-f]{64}$/);
    expect(fingerprintB).not.toBe(fingerprintA);
  });
});
