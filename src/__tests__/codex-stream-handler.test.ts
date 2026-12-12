import { describe, expect, it, vi } from 'vitest';
import {
  createStreamTrackingState,
  emitCodexItemCompleted,
  emitCodexItemStart,
  emitCodexItemUpdate,
  emitResult,
} from '../infra/codex/CodexStreamHandler.js';
import type { StreamCallback } from '../core/workflow/types.js';

describe('CodexStreamHandler emitResult', () => {
  it('Include failure classification in the result event', () => {
    const onStream: StreamCallback = vi.fn();

    emitResult(onStream, false, 'Workflow interrupted by user (SIGINT)', 'session-1', 'external_abort');

    expect(onStream).toHaveBeenCalledWith({
      type: 'result',
      data: {
        result: 'Workflow interrupted by user (SIGINT)',
        sessionId: 'session-1',
        success: false,
        error: 'Workflow interrupted by user (SIGINT)',
        failureCategory: 'external_abort',
      },
    });
  });
});

describe('CodexStreamHandler active tool tracking', () => {
  it('Update the active state of command_exaction even when there is no user-fashing stream callback', () => {
    const state = createStreamTrackingState();

    emitCodexItemStart(
      { id: 'cmd-1', type: 'command_execution', command: 'npm run test:e2e:mock' },
      undefined,
      state,
    );

    expect(state.activeTool).toEqual({
      id: 'cmd-1',
      tool: 'Bash',
      input: { command: 'npm run test:e2e:mock' },
    });

    emitCodexItemCompleted(
      {
        id: 'cmd-1',
        type: 'command_execution',
        status: 'completed',
        exit_code: 0,
        aggregated_output: 'done',
      },
      undefined,
      state,
    );

    expect(state.activeTool).toBeUndefined();
  });

  it('Unided command_exaction complete', () => {
    const state = createStreamTrackingState();

    emitCodexItemStart(
      { type: 'command_execution', command: 'npm run test:e2e:mock' },
      undefined,
      state,
    );

    expect(state.activeTool).toEqual({
      id: expect.stringMatching(/^item_/),
      tool: 'Bash',
      input: { command: 'npm run test:e2e:mock' },
    });

    emitCodexItemCompleted(
      {
        type: 'command_execution',
        status: 'completed',
        exit_code: 0,
        aggregated_output: 'done',
      },
      undefined,
      state,
    );

    expect(state.activeTool).toBeUndefined();
  });

  it('If no id is completed, the next command will be recorded in action command state', () => {
    const state = createStreamTrackingState();

    emitCodexItemStart({ type: 'command_execution', command: 'npm test' }, undefined, state);
    const firstId = state.activeTool?.id;

    emitCodexItemCompleted(
      {
        type: 'command_execution',
        status: 'completed',
        exit_code: 0,
        aggregated_output: 'done',
      },
      undefined,
      state,
    );
    emitCodexItemStart({ type: 'command_execution', command: 'npm run lint' }, undefined, state);

    expect(state.activeTool).toEqual({
      id: expect.stringMatching(/^item_/),
      tool: 'Bash',
      input: { command: 'npm run lint' },
    });
    expect(state.activeTool?.id).not.toBe(firstId);
  });
});

describe('CodexStreamHandler reasoning summaries', () => {
  it('Converting item to thinking events and not duplicated updates', () => {
    const onStream: StreamCallback = vi.fn();
    const state = createStreamTrackingState();

    emitCodexItemUpdate(
      { id: 'reasoning-1', type: 'reasoning', text: 'summary draft' },
      onStream,
      state,
    );
    emitCodexItemCompleted(
      { id: 'reasoning-1', type: 'reasoning', text: 'summary draft completed' },
      onStream,
      state,
    );

    expect(onStream).toHaveBeenNthCalledWith(1, {
      type: 'thinking',
      data: { thinking: 'summary draft' },
    });
    expect(onStream).toHaveBeenNthCalledWith(2, {
      type: 'thinking',
      data: { thinking: ' completed\n' },
    });
    expect(onStream).toHaveBeenCalledTimes(2);
  });
});
