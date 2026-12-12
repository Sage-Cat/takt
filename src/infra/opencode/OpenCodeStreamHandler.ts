/**
 * OpenCode stream event handling.
 *
 * Converts OpenCode SDK SSE events into the unified StreamCallback format
 * used throughout the takt codebase.
 */

import type { StreamCallback } from '../../shared/types/provider.js';
import {
  createBoundedSensitiveValues,
  type BoundedSensitiveValues,
  sanitizeSensitiveTextWithKnownValues,
  sanitizeSensitiveValue,
  sanitizeSensitiveValueWithKnownValues,
} from '../../shared/utils/sensitiveText.js';
import { maskSensitiveTextChunks, SensitiveTextStreamBuffer, type SensitiveTextCommit } from '../../shared/utils/sensitive-stream.js';
import {
  maskOpenCodeToolContentInText,
  sanitizeOpenCodeToolInput,
} from './tool-input-sanitizer.js';

/** Subset of OpenCode Part types relevant for stream handling */
export interface OpenCodeTextPart {
  id: string;
  sessionID: string;
  type: 'text';
  text: string;
}

export interface OpenCodeReasoningPart {
  id: string;
  sessionID: string;
  type: 'reasoning';
  text: string;
}

export interface OpenCodeToolPart {
  id: string;
  sessionID: string;
  type: 'tool';
  callID: string;
  tool: string;
  state: OpenCodeToolState;
}

export type OpenCodeToolState =
  | { status: 'pending'; input: Record<string, unknown> }
  | { status: 'running'; input: Record<string, unknown>; title?: string }
  | {
    status: 'completed';
    input: Record<string, unknown>;
    output: string;
    title: string;
    metadata?: Record<string, unknown>;
  }
  | { status: 'error'; input: Record<string, unknown>; error: string };

export type OpenCodePart = OpenCodeTextPart | OpenCodeReasoningPart | OpenCodeToolPart | { id: string; type: string; sessionID?: string };

export type OpenCodeStreamTrackingLimitReason =
  | 'event_count'
  | 'tracked_id_count'
  | 'text_bytes'
  | 'reasoning_bytes';

/** OpenCode SSE event types relevant for stream handling */
export interface OpenCodeMessagePartUpdatedEvent {
  type: 'message.part.updated';
  properties: { part: OpenCodePart; delta?: string };
}

export interface OpenCodeSessionIdleEvent {
  type: 'session.idle';
  properties: { sessionID: string };
}

export interface OpenCodeSessionStatusEvent {
  type: 'session.status';
  properties: {
    sessionID: string;
    status: { type: 'idle' | 'busy' | 'retry'; attempt?: number; message?: string; next?: number };
  };
}

export interface OpenCodeSessionErrorEvent {
  type: 'session.error';
  properties: {
    sessionID?: string;
    error?: { name: string; data: { message: string } };
  };
}

export interface OpenCodeMessageUpdatedEvent {
  type: 'message.updated';
  properties: {
    info: {
      sessionID: string;
      role: 'assistant' | 'user';
      time?: { created?: number; completed?: number };
      error?: unknown;
    };
  };
}

export interface OpenCodeMessageCompletedEvent {
  type: 'message.completed';
  properties: {
    info: {
      sessionID: string;
      role: 'assistant' | 'user';
      error?: unknown;
    };
  };
}

export interface OpenCodeMessageFailedEvent {
  type: 'message.failed';
  properties: {
    info: {
      sessionID: string;
      role: 'assistant' | 'user';
      error?: unknown;
    };
  };
}

export interface OpenCodePermissionAskedEvent {
  type: 'permission.asked';
  properties: {
    id: string;
    sessionID: string;
    permission: string;
    patterns: string[];
    metadata: Record<string, unknown>;
    always: string[];
  };
}

export interface OpenCodeQuestionAskedEvent {
  type: 'question.asked';
  properties: {
    id: string;
    sessionID: string;
    questions: Array<{
      question: string;
      header: string;
      options: Array<{
        label: string;
        description: string;
      }>;
      multiple?: boolean;
    }>;
  };
}

export type OpenCodeStreamEvent =
  | OpenCodeMessagePartUpdatedEvent
  | OpenCodeMessageUpdatedEvent
  | OpenCodeMessageCompletedEvent
  | OpenCodeMessageFailedEvent
  | OpenCodeSessionStatusEvent
  | OpenCodeSessionIdleEvent
  | OpenCodeSessionErrorEvent
  | OpenCodePermissionAskedEvent
  | OpenCodeQuestionAskedEvent
  | { type: string; properties: Record<string, unknown> };

/** Volume/memory limits applied to a single attempt's stream tracking. */
export interface OpenCodeStreamLimits {
  /** Maximum visible text cumulative bytes. */
  textByteLimit: number;
  /** reasoning Maximum byte. */
  reasoningByteLimit: number;
  /** I’ll track him down part/tool ID Maximum number of memory. */
  idLimit: number;
}

/** Tracking state for stream offsets during a single OpenCode session */
export interface StreamTrackingState {
  textOffsets: Map<string, number>;
  thinkingOffsets: Map<string, number>;
  responseBuffer: SensitiveTextStreamBuffer;
  pendingResponseChunks: Array<{ kind: 'text' | 'thinking'; partId: string; text: string }>;
  partTypes: Map<string, string>;
  startedTools: Set<string>;
  sensitiveSources: BoundedSensitiveValues;
  eventCount: number;
  textBytes: number;
  reasoningBytes: number;
  trackedIds: Set<string>;
  limits: OpenCodeStreamLimits;
  trackingLimitReason?: OpenCodeStreamTrackingLimitReason;
  exhausted: boolean;
}

// The only thing this guard protects is the "Operation Flood without Content."
// If you're running, you're going to have to run faster than the speed limit.
// We're going to have to put the ball in a position where it doesn't have to be in a position where it doesn't have to be in a position where it has to be in a position where it has to be in a position where it has to be measured.
// This guard will break in, and obedience will turn over.
//
// In fact, it's about 100,000 characters per preview:
// A successful review has reached 8,816 / 9,622 events.
// So let's look at some examples.
// We can reach 130,000 to 360,000 events.
//
// Even this value can be detected within minutes, since the event flood is thousands of seconds per second.
// Normal generation won't reach because it's adjusted to token generation speed. The guard is integer.
// It's not going to increase memory costs if you increase the limit because you only keep it.
export const OPENCODE_STREAM_EVENT_LIMIT = 500_000;
export const OPENCODE_STREAM_ID_LIMIT = 8_192;
// A sound implementation of text 65.5KB / reasons 28.4KBc c.13/3.5.
// This limit is not a degeneration detector but a back-up stop at any rate
// So we're going to put it over one digit away from the actual measurements.
// You shouldn't put an upper bound on the same scale as the actual measurements of the normal system.
export const OPENCODE_STREAM_TEXT_BYTE_LIMIT = 1024 * 1024;
export const OPENCODE_STREAM_REASONING_BYTE_LIMIT = 4 * 1024 * 1024;
export const OPENCODE_STREAM_TRACKING_LIMIT_MESSAGE = 'OpenCode stream tracking limit exceeded';

function resolveLimitEnvInt(name: string, fallback: number): number {
  const fromEnv = Number(process.env[name]);
  return Number.isFinite(fromEnv) && fromEnv > 0 ? Math.floor(fromEnv) : fallback;
}

/**
 * We'll evaluate it on the call.
 * Unv > configsynv is a temporary overwritten and operational adjustment for testing and testing).
 * The maximum capacity limit cannot be cut by the profile file.
 */
export function resolveOpenCodeStreamLimits(
  guards?: { textByteLimit?: number; reasoningByteLimit?: number },
): OpenCodeStreamLimits {
  return {
    textByteLimit: resolveLimitEnvInt(
      'TAKT_OPENCODE_STREAM_TEXT_BYTE_LIMIT',
      guards?.textByteLimit ?? OPENCODE_STREAM_TEXT_BYTE_LIMIT,
    ),
    reasoningByteLimit: resolveLimitEnvInt(
      'TAKT_OPENCODE_STREAM_REASONING_BYTE_LIMIT',
      guards?.reasoningByteLimit ?? OPENCODE_STREAM_REASONING_BYTE_LIMIT,
    ),
    idLimit: resolveLimitEnvInt('TAKT_OPENCODE_STREAM_ID_LIMIT', OPENCODE_STREAM_ID_LIMIT),
  };
}

export function createStreamTrackingState(
  limits?: OpenCodeStreamLimits,
  sensitiveSources?: BoundedSensitiveValues,
): StreamTrackingState {
  return {
    textOffsets: new Map<string, number>(),
    thinkingOffsets: new Map<string, number>(),
    responseBuffer: new SensitiveTextStreamBuffer(),
    pendingResponseChunks: [],
    partTypes: new Map<string, string>(),
    startedTools: new Set<string>(),
    sensitiveSources: sensitiveSources ?? createBoundedSensitiveValues(),
    eventCount: 0,
    textBytes: 0,
    reasoningBytes: 0,
    trackedIds: new Set<string>(),
    limits: limits ?? resolveOpenCodeStreamLimits(),
    trackingLimitReason: undefined,
    exhausted: false,
  };
}

export function trackOpenCodeTextBytes(state: StreamTrackingState, text: string): boolean {
  if (state.exhausted) {
    return false;
  }
  const nextTextBytes = state.textBytes + Buffer.byteLength(text, 'utf8');
  if (nextTextBytes > state.limits.textByteLimit) {
    exhaustStreamTrackingState(state, 'text_bytes');
    return false;
  }
  state.textBytes = nextTextBytes;
  return true;
}

export function trackOpenCodeReasoningBytes(state: StreamTrackingState, text: string): boolean {
  if (state.exhausted) {
    return false;
  }
  const nextReasoningBytes = state.reasoningBytes + Buffer.byteLength(text, 'utf8');
  if (nextReasoningBytes > state.limits.reasoningByteLimit) {
    exhaustStreamTrackingState(state, 'reasoning_bytes');
    return false;
  }
  state.reasoningBytes = nextReasoningBytes;
  return true;
}

function exhaustStreamTrackingState(
  state: StreamTrackingState,
  reason?: OpenCodeStreamTrackingLimitReason,
): void {
  if (reason !== undefined && state.trackingLimitReason === undefined) {
    state.trackingLimitReason = reason;
  }
  state.textOffsets.clear();
  state.thinkingOffsets.clear();
  state.responseBuffer = new SensitiveTextStreamBuffer();
  state.pendingResponseChunks = [];
  state.partTypes.clear();
  state.startedTools.clear();
  state.trackedIds.clear();
  state.exhausted = true;
}

function trackStreamId(state: StreamTrackingState, id: string): boolean {
  if (state.exhausted) {
    return false;
  }
  if (state.trackedIds.has(id)) {
    return true;
  }
  if (state.trackedIds.size >= state.limits.idLimit) {
    exhaustStreamTrackingState(state, 'tracked_id_count');
    return false;
  }
  state.trackedIds.add(id);
  return true;
}

function rememberPartType(state: StreamTrackingState, part: OpenCodePart): void {
  const partId = part.type === 'tool'
    ? ((part as OpenCodeToolPart).callID || part.id)
    : part.id;
  state.partTypes.set(partId, part.type);
}

export function describeOpenCodeStreamTrackingLimitFailure(
  reason: OpenCodeStreamTrackingLimitReason | undefined,
): string {
  return reason === undefined
    ? OPENCODE_STREAM_TRACKING_LIMIT_MESSAGE
    : `${OPENCODE_STREAM_TRACKING_LIMIT_MESSAGE}: ${reason}`;
}

export function trackOpenCodeStreamEvent(
  state: StreamTrackingState,
  event: OpenCodeStreamEvent,
): boolean {
  if (state.exhausted) {
    return false;
  }
  if (event.type !== 'message.part.delta' && event.type !== 'message.part.updated') {
    state.eventCount += 1;
    if (state.eventCount > OPENCODE_STREAM_EVENT_LIMIT) {
      exhaustStreamTrackingState(state, 'event_count');
      return false;
    }
  }
  if (event.type === 'message.part.updated') {
    const part = event.properties['part'] as OpenCodePart;
    const partId = part.type === 'tool'
      ? ((part as OpenCodeToolPart).callID || part.id)
      : part.id;
    if (!trackStreamId(state, partId)) {
      return false;
    }
    rememberPartType(state, part);
    return true;
  }
  if (event.type === 'message.part.delta') {
    const partId = event.properties['partID'];
    return typeof partId !== 'string' || trackStreamId(state, partId);
  }
  return true;
}

// ---- Stream emission helpers ----

export function emitInit(
  onStream: StreamCallback | undefined,
  model: string,
  sessionId: string,
): void {
  if (!onStream) return;
  onStream({
    type: 'init',
    data: {
      model,
      sessionId,
    },
  });
}

export function emitText(onStream: StreamCallback | undefined, text: string): void {
  if (!onStream || !text) return;
  onStream({ type: 'text', data: { text } });
}

export function emitThinking(onStream: StreamCallback | undefined, thinking: string): void {
  if (!onStream || !thinking) return;
  onStream({ type: 'thinking', data: { thinking } });
}

function emitCommittedResponse(onStream: StreamCallback | undefined, state: StreamTrackingState, commit: SensitiveTextCommit): void {
  const { committed, pending } = maskSensitiveTextChunks(commit, state.pendingResponseChunks);
  state.pendingResponseChunks = pending;
  for (const chunk of committed) {
    if (chunk.kind === 'text') emitText(onStream, chunk.text);
    else emitThinking(onStream, chunk.text);
  }
}

/** text/thinking  part The boundary is not confirmed, and the body boundary of tool events etc flush . */
export function writeSensitiveText(
  state: StreamTrackingState, kind: 'text' | 'thinking', partId: string, text: string, onStream: StreamCallback | undefined,
): void {
  if (text === '') return;
  const previous = state.pendingResponseChunks.at(-1);
  if (previous?.partId === partId && previous.kind === kind) previous.text += text;
  else state.pendingResponseChunks.push({ kind, partId, text });
  emitCommittedResponse(onStream, state, state.responseBuffer.write(text, state.sensitiveSources));
}

export function flushSensitiveTextStreams(onStream: StreamCallback | undefined, state: StreamTrackingState): void {
  emitCommittedResponse(onStream, state, state.responseBuffer.flush(state.sensitiveSources));
  state.sensitiveSources.collect(state.responseBuffer.sensitiveValues);
}

export function emitToolUse(
  onStream: StreamCallback | undefined,
  tool: string,
  input: Record<string, unknown>,
  id: string,
  sensitiveSources: unknown,
): void {
  if (!onStream) return;
  const maskedInput = sanitizeSensitiveValueWithKnownValues(
    sanitizeOpenCodeToolInput(input, tool), sensitiveSources,
  ) as Record<string, unknown>;
  onStream({ type: 'tool_use', data: { tool, input: maskedInput, id } });
}

export function emitToolResult(
  onStream: StreamCallback | undefined,
  content: string,
  isError: boolean,
  sensitiveSources: unknown,
  id: string,
  tool?: string,
  input?: Record<string, unknown>,
  fileChangeApplied = false,
): void {
  if (!onStream) return;
  const contentWithoutToolBody = tool === undefined
    ? content
    : maskOpenCodeToolContentInText(content, tool, input);
  onStream({
    type: 'tool_result',
    data: {
      id,
      content: sanitizeSensitiveTextWithKnownValues(contentWithoutToolBody, sensitiveSources),
      isError,
      ...(fileChangeApplied ? { fileChangeApplied: true } : {}),
    },
  });
}

export function emitPermissionAsked(
  onStream: StreamCallback | undefined,
  data: {
    requestId: string;
    sessionId: string;
    permission: string;
    patterns: string[];
    always: string[];
    reply: string;
  },
): void {
  if (!onStream) return;
  onStream({
    type: 'permission_asked',
    data: {
      ...data,
      permission: sanitizeSensitiveValue(data.permission) as string,
      patterns: sanitizeSensitiveValue(data.patterns) as string[],
      always: sanitizeSensitiveValue(data.always) as string[],
    },
  });
}

export function emitPermissionSummary(
  onStream: StreamCallback | undefined,
  data: {
    sessionId: string;
    permissionMode?: string;
    allowedTools?: readonly string[];
    networkAccess?: boolean;
    resolvedPermissions: Array<{ permission: string; pattern: string; action: string }>;
  },
): void {
  if (!onStream) return;
  onStream({ type: 'permission_summary', data });
}

export function emitResult(
  onStream: StreamCallback | undefined,
  success: boolean,
  result: string,
  sessionId: string,
  sensitiveSources: unknown,
): void {
  if (!onStream) return;
  const sanitizedResult = sanitizeSensitiveTextWithKnownValues(result, sensitiveSources);
  onStream({
    type: 'result',
    data: {
      result: sanitizedResult,
      sessionId,
      success,
      error: success ? undefined : sanitizedResult || undefined,
    },
  });
}

/** Process a message.part.updated event and emit appropriate stream events */
export function handlePartUpdated(
  part: OpenCodePart,
  delta: string | undefined,
  onStream: StreamCallback | undefined,
  state: StreamTrackingState,
): boolean {
  const partId = part.type === 'tool'
    ? (((part as OpenCodeToolPart).callID) || part.id)
    : part.id;
  if (!trackStreamId(state, partId)) {
    return false;
  }
  rememberPartType(state, part);
  switch (part.type) {
    case 'text': {
      if (!onStream) return true;
      const textPart = part as OpenCodeTextPart;
      if (delta) {
        writeSensitiveText(state, 'text', textPart.id, delta, onStream);
        const previous = state.textOffsets.get(textPart.id) ?? 0;
        state.textOffsets.set(textPart.id, previous + delta.length);
      } else {
        const prev = state.textOffsets.get(textPart.id) ?? 0;
        if (textPart.text.length > prev) {
          writeSensitiveText(state, 'text', textPart.id, textPart.text.slice(prev), onStream);
          state.textOffsets.set(textPart.id, textPart.text.length);
        }
      }
      break;
    }
    case 'reasoning': {
      if (!onStream) return true;
      const reasoningPart = part as OpenCodeReasoningPart;
      if (delta) {
        if (!trackOpenCodeReasoningBytes(state, delta)) return false;
        writeSensitiveText(state, 'thinking', reasoningPart.id, delta, onStream);
        const previous = state.thinkingOffsets.get(reasoningPart.id) ?? 0;
        state.thinkingOffsets.set(reasoningPart.id, previous + delta.length);
      } else {
        const prev = state.thinkingOffsets.get(reasoningPart.id) ?? 0;
        if (reasoningPart.text.length > prev) {
          const nextText = reasoningPart.text.slice(prev);
          if (!trackOpenCodeReasoningBytes(state, nextText)) return false;
          writeSensitiveText(state, 'thinking', reasoningPart.id, nextText, onStream);
          state.thinkingOffsets.set(reasoningPart.id, reasoningPart.text.length);
        }
      }
      break;
    }
    case 'tool': {
      const toolPart = part as OpenCodeToolPart;
      return handleToolPartUpdated(toolPart, onStream, state);
    }
    default:
      break;
  }
  return true;
}

function hasAppliedOpenCodeEdit(metadata: Record<string, unknown> | undefined): boolean {
  const files = metadata?.files;
  return Array.isArray(files) && files.some((file: unknown) => {
    if (file === null || typeof file !== 'object') return false;
    // OpenCode v2 edit includes an applied patch and change counts in its success metadata.
    const { patch, additions, deletions } = file as Record<string, unknown>;
    return typeof patch === 'string' && patch.trim() !== ''
      && ((typeof additions === 'number' && additions > 0) || (typeof deletions === 'number' && deletions > 0));
  });
}

function handleToolPartUpdated(
  toolPart: OpenCodeToolPart,
  onStream: StreamCallback | undefined,
  state: StreamTrackingState,
): boolean {
  state.sensitiveSources.collect(toolPart.state.input);
  // Writeing is being generated. Input in v2.started does not have a real argument and will be determined by the subsequent running.
  if (toolPart.state.status === 'pending') return true;

  const toolId = toolPart.callID || toolPart.id;
  const isNewTool = !state.startedTools.has(toolId);
  if (isNewTool) {
    state.startedTools.add(toolId);
  }
  if (!onStream) return true;

  if (isNewTool || toolPart.state.status === 'completed' || toolPart.state.status === 'error') {
    flushSensitiveTextStreams(onStream, state);
  }
  if (isNewTool) {
    emitToolUse(onStream, toolPart.tool, toolPart.state.input, toolId, state.sensitiveSources);
  }

  switch (toolPart.state.status) {
    case 'completed':
      emitToolResult(
        onStream,
        toolPart.state.output,
        false,
        state.sensitiveSources,
        toolId,
        toolPart.tool,
        toolPart.state.input,
        toolPart.tool === 'edit' && hasAppliedOpenCodeEdit(toolPart.state.metadata),
      );
      break;
    case 'error':
      emitToolResult(
        onStream,
        toolPart.state.error,
        true,
        state.sensitiveSources,
        toolId,
        toolPart.tool,
        toolPart.state.input,
      );
      break;
  }
  return true;
}
