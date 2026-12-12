import { describe, expect, it, vi } from 'vitest';
import {
  createStreamTrackingState,
  flushSensitiveTextStreams,
  handlePartUpdated,
  type OpenCodeToolPart,
  type OpenCodeToolState,
} from '../infra/opencode/OpenCodeStreamHandler.js';
import type { StreamCallback } from '../shared/types/provider.js';

function toolPart(state: OpenCodeToolState, callID = 'call-1', tool = 'read'): OpenCodeToolPart {
  return { id: `part-${callID}`, sessionID: 'session-1', type: 'tool', callID, tool, state };
}

describe('Verification and notification of OpenCode tool input', () => {
  it.each([{}, { filePath: '/partial' }])('pending Contact Us %j will not be notified and will notify the final arguments first', (pendingInput) => {
    const state = createStreamTrackingState();
    const onStream = vi.fn<StreamCallback>();
    const input = { filePath: '/context/specifications/gherkin.feature' };
    for (let index = 0; index < 2; index++) {
      handlePartUpdated(toolPart({ status: 'pending', input: pendingInput }), undefined, onStream, state);
    }
    expect(onStream).not.toHaveBeenCalled();

    for (let index = 0; index < 3; index++) {
      handlePartUpdated(toolPart({ status: 'running', input }), undefined, onStream, state);
    }
    expect(onStream).toHaveBeenCalledExactlyOnceWith({ type: 'tool_use', data: { tool: 'read', input, id: 'call-1' } });
    handlePartUpdated(toolPart({ status: 'completed', input, output: 'Contact Us', title: 'Premature' }), undefined, onStream, state);
    expect(onStream.mock.calls.map(([event]) => event)).toEqual([
      { type: 'tool_use', data: { tool: 'read', input, id: 'call-1' } },
      { type: 'tool_result', data: { id: 'call-1', content: 'Contact Us', isError: false } },
    ]);
  });

  it.each(['completed', 'error'] as const)('running without observation %s Notify the input before the result', (status) => {
    const state = createStreamTrackingState();
    const onStream = vi.fn<StreamCallback>();
    const input = { command: 'cat /context/specifications/gherkin.feature' };
    handlePartUpdated(toolPart({ status: 'pending', input: {} }, 'call-terminal', 'bash'), undefined, onStream, state);
    handlePartUpdated(toolPart(status === 'completed'
      ? { status, input, output: 'Contact Us', title: 'Premature' }
      : { status, input, error: 'Read failure' }, 'call-terminal', 'bash'), undefined, onStream, state);
    expect(onStream.mock.calls.map(([event]) => event)).toEqual([
      { type: 'tool_use', data: { tool: 'bash', input, id: 'call-terminal' } },
      { type: 'tool_result', data: { id: 'call-terminal', content: status === 'completed' ? 'Contact Us' : 'Read failure', isError: status === 'error' } },
    ]);
  });

  it.each(['completed', 'error'] as const)('First observation %s But the same ID Notify the start and result as order', (status) => {
    const state = createStreamTrackingState();
    const onStream = vi.fn<StreamCallback>();
    const input = { filePath: '/spec.feature' };
    handlePartUpdated(toolPart(status === 'completed'
      ? { status, input, output: 'Contact Us', title: 'Premature' }
      : { status, input, error: 'Read failure' }), undefined, onStream, state);
    expect(onStream.mock.calls.map(([event]) => event)).toEqual([
      { type: 'tool_use', data: { tool: 'read', input, id: 'call-1' } },
      { type: 'tool_result', data: { id: 'call-1', content: status === 'completed' ? 'Contact Us' : 'Read failure', isError: status === 'error' } },
    ]);
  });

  it('If you have a tool that doesn’t have any arguments, you’re not going to have to do it again', () => {
    const state = createStreamTrackingState();
    const onStream = vi.fn<StreamCallback>();
    handlePartUpdated(toolPart({ status: 'pending', input: {} }, 'no-args', 'clock'), undefined, onStream, state);
    expect(onStream).not.toHaveBeenCalled();
    for (let index = 0; index < 3; index++) {
      handlePartUpdated(toolPart({ status: 'running', input: {} }, 'no-args', 'clock'), undefined, onStream, state);
    }
    expect(onStream).toHaveBeenCalledExactlyOnceWith({ type: 'tool_use', data: { tool: 'clock', input: {}, id: 'no-args' } });
  });

  it.each([
    { tool: 'write', body: { content: 'Contact Us' } },
    { tool: 'edit', body: { oldString: 'Previous post', newString: 'Post-Change Text' } },
    { tool: 'apply_patch', body: { patchText: '*** Begin Patch\n Text\n*** End Patch' } },
  ])('$tool summarizing the delayed body and masking the confidential and previous pending text', ({ tool, body }) => {
    const state = createStreamTrackingState();
    const onStream = vi.fn<StreamCallback>();
    const secret = 'synthetic-private-value';
    const input = { filePath: '/file', token: secret, ...body };
    handlePartUpdated({ id: 'text', sessionID: 'session-1', type: 'text', text: `Just before ${secret}` }, undefined, onStream, state);
    handlePartUpdated(toolPart({ status: 'pending', input: {} }, 'masked', tool), undefined, onStream, state);
    expect(onStream).not.toHaveBeenCalled();
    handlePartUpdated(toolPart({ status: 'error', input, error: `${Object.values(body).join('\n')}\n${secret}` }, 'masked', tool), undefined, onStream, state);
    const events = onStream.mock.calls.map(([event]) => event);
    expect(events.map((event) => event.type)).toEqual(['text', 'tool_use', 'tool_result']);
    expect(events[0]).toEqual({ type: 'text', data: { text: 'Just before [REDACTED]' } });
    const use = events.find((event) => event.type === 'tool_use');
    expect(use?.data.input).toMatchObject({ filePath: '/file', token: '[REDACTED]' });
    for (const [key, value] of Object.entries(body)) {
      expect(use?.data.input[key]).toEqual({ sha256: expect.stringMatching(/^[a-f0-9]{12}$/), length: value.length });
      for (const event of events) expect(JSON.stringify(event)).not.toContain(value);
    }
    for (const event of events) expect(JSON.stringify(event)).not.toContain(secret);
    expect(input.token).toBe(secret);
    for (const [key, value] of Object.entries(body)) expect(input[key as keyof typeof input]).toBe(value);
  });

  it('Even without a notice, we collect classified values from the input in the penting', () => {
    const state = createStreamTrackingState();
    handlePartUpdated(toolPart({ status: 'pending', input: { token: 'synthetic-pending-value' } }), undefined, undefined, state);
    const onStream = vi.fn<StreamCallback>();
    handlePartUpdated({ id: 'text', sessionID: 'session-1', type: 'text', text: 'synthetic-pending-value' }, undefined, onStream, state);
    flushSensitiveTextStreams(onStream, state);
    expect(onStream).toHaveBeenCalledExactlyOnceWith({ type: 'text', data: { text: '[REDACTED]' } });
  });

  it('Postwarn notices are also stopped, including the existing ID limit', () => {
    const state = createStreamTrackingState({ idLimit: 1, textByteLimit: 1024, reasoningByteLimit: 1024 });
    const onStream = vi.fn<StreamCallback>();
    expect(handlePartUpdated(toolPart({ status: 'pending', input: {} }, 'first'), undefined, onStream, state)).toBe(true);
    expect(handlePartUpdated(toolPart({ status: 'pending', input: {} }, 'second'), undefined, onStream, state)).toBe(false);
    expect(handlePartUpdated(toolPart({ status: 'running', input: { filePath: '/spec.feature' } }, 'first'), undefined, onStream, state)).toBe(false);
    expect(onStream).not.toHaveBeenCalled();
    expect(state.trackingLimitReason).toBe('tracked_id_count');
    expect(state.trackedIds.size).toBe(0);
    expect(state.startedTools.size).toBe(0);
  });
});
