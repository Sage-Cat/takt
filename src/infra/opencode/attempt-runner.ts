/**
 * OpenCode SDK integration for agent interactions
 *
 * Runs calls through the OpenCode v2 transport.
 * Follows the same patterns as the Codex client.
 */

import type { AgentResponse } from '../../core/models/index.js';
import type { OpenCodeExecutionContext } from './execution-context.js';
import { normalizeOpenCodeExternalDirectories, normalizeOpenCodeWorkspaceDirectories } from './external-directories.js';
import { isOpenCodeManagerExternalDirectoryRequestAllowed, resolveOpenCodeManagerAccess } from './manager-access.js';
import { mapsToOpenCodeEditPermission, toOpenCodeMcpServerPermission } from './allowedTools.js';
import { AskUserQuestionDeniedError } from '../../core/workflow/ask-user-question-error.js';
import { buildStructuredJsonSchemaInstruction } from '../../shared/prompts/index.js';
import { parseStructuredOutputObject } from '../../agents/structured-caller/shared.js';
import { createLogger, getErrorMessage, createStreamDiagnostics, type StreamDiagnostics } from '../../shared/utils/index.js';
import { parseProviderModel } from '../../shared/utils/providerModel.js';
import {
  buildOpenCodePermissionRuleset,
  buildOpenCodePromptTools,
  buildOpenCodeSessionPermission,
  resolveOpenCodePermissionReply,
  type OpenCodeCompactSessionOptions,
  type OpenCodeCallOptions,
} from './types.js';
import {
  type OpenCodeStreamEvent,
  type OpenCodePart,
  type OpenCodeTextPart,
  type OpenCodeToolPart,
  createStreamTrackingState,
  describeOpenCodeStreamTrackingLimitFailure,
  emitInit,
  emitPermissionAsked,
  emitPermissionSummary,
  emitResult,
  flushSensitiveTextStreams,
  handlePartUpdated,
  OPENCODE_STREAM_TRACKING_LIMIT_MESSAGE,
  writeSensitiveText,
  trackOpenCodeReasoningBytes,
} from './OpenCodeStreamHandler.js';
import {
  buildToolGuardCorrectionPrompt,
  buildToolGuardRetryPrompt,
  clearToolGuardPendingCorrection,
  createToolGuardRecoveryState,
  markToolGuardCorrectionPending,
  markToolGuardFreshSessionUsed,
  resolveToolGuardRecoveryAction,
  type ToolGuardRecoverableFailure,
} from './tool-guard.js';
import {
  resolveOpenCodeGuardSuite,
  resolveOpenCodeGuardPolicy,
  type OpenCodeGuardAbortKind,
  type OpenCodeGuardSuite,
} from './guards/index.js';
import { extractOpenCodeToolRejection } from './guards/tool-events.js';
import {
  parseServerAvailableTools,
} from './unavailable-tool-recovery.js';
import { createOpenCodeSessionLifecycle } from './session-lifecycle.js';
import type { OpenCodeSessionLifecycle, OpenCodeSessionStopResult } from './session-lifecycle.js';
import {
  AGENT_FAILURE_CATEGORIES,
  createPartTimeoutReason,
  type AgentFailureCategory,
} from '../../shared/types/agent-failure.js';
import { buildRateLimitedResponseFields, classifyRateLimitError, type RateLimitClass } from '../rate-limit/detection.js';
import {
  sanitizeSensitiveText,
  sanitizeSensitiveTextWithKnownValues,
  sanitizeSensitiveValue,
} from '../../shared/utils/sensitiveText.js';
import {
  maskOpenCodeToolContentInText,
  sanitizeOpenCodeToolInput,
} from './tool-input-sanitizer.js';
import {
  acquireOpenCodeClient,
  OpenCodeSharedServerInvalidationError,
  resetSharedServerPool,
  sharedServerInvalidationError,
  throwIfSharedServerInvalidated,
  type OpencodeClient,
} from './server-pool.js';
import { compactOpenCodeSessionWithCoordinator } from './compaction-coordinator.js';

export type { OpenCodeCallOptions } from './types.js';

const TAKT_AGENT = 'takt';
const TAKT_AGENT_REVIEW = 'takt-review';
const TAKT_AGENT_REPORT = 'takt-report';
const TAKT_AGENT_READ = 'takt-read';

/**
 * Remove session ID of which event belongs. The event bus is the entire server.
 * It's a very simple thing to do.
 * We need to react to the LSP File Watch brothers' sessions.
 * (When reset at the event, the generation will hang forever, even if it is dead.)
 */
function extractEventSessionId(event: OpenCodeStreamEvent): string | undefined {
  const props = event.properties as Record<string, unknown> | undefined;
  if (!props) return undefined;
  if (typeof props.sessionID === 'string') return props.sessionID;
  const part = props.part as { sessionID?: unknown } | undefined;
  if (part !== undefined && typeof part.sessionID === 'string') return part.sessionID;
  const info = props.info as { sessionID?: unknown } | undefined;
  if (info !== undefined && typeof info.sessionID === 'string') return info.sessionID;
  return undefined;
}

function sanitizeToolCallInputForLogging(tool: string, value: Record<string, unknown>): unknown {
  return sanitizeOpenCodeToolInput(value, tool);
}

function sanitizeToolGuardFailure(
  failure: ToolGuardRecoverableFailure,
  tool: string,
  input: unknown,
): ToolGuardRecoverableFailure {
  return {
    ...failure,
    message: sanitizeSensitiveTextWithKnownValues(
      maskOpenCodeToolContentInText(failure.message, tool, input),
      input,
    ),
  };
}

function selectTaktAgent(options: OpenCodeCallOptions): string {
  const { allowedTools } = options;
  if (allowedTools !== undefined && allowedTools.length === 0) {
    return TAKT_AGENT_REPORT;
  }
  if (options.internalAgentIsolation === 'strict-readonly' && options.allowReadonlyFileRead === true) {
    return TAKT_AGENT_READ;
  }
  const hasBash = allowedTools === undefined
    || allowedTools.some((t) => t.trim().toLowerCase() === 'bash');
  const hasEdit = allowedTools === undefined
    || allowedTools.some((t) => mapsToOpenCodeEditPermission(t));
  if (hasEdit && hasBash) {
    return TAKT_AGENT;
  }
  return TAKT_AGENT_REVIEW;
}

const log = createLogger('opencode-sdk');

/**
 * When OpenCode refuses tool calls, remove the tool name and error sentence.
 *
 * OpenCode 2 Types of rejection `invalid` The pseudo tool **status: 'completed'**
 * I'm going to use the name of the tool that doesn't exist
 * A native tool reported invalid arguments: `Required argument 'filePath' is missing or invalid`).
 *
 * So, we're going to have to make sure that all three detectors don't see the state = = 'error'
 * Enter a blind spot.
 * We're not going to fire any of these errors.
 * I burned it down, and then invalid was complete, so the tool was successful.
 * As a result, he resets to the number of blanks.
 *
 * The original tool name we're going to call is in state. input.tool.
 * I judge by total volume, so I won't fire on one or two flying models on my own.
 */
const OPENCODE_STREAM_ABORTED_MESSAGE = 'OpenCode execution aborted';
const OPENCODE_PENDING_PART_DELTA_LIMIT_PROTOCOL_FAILURE =
  'OpenCode stream protocol failure: unresolved part delta count exceeded';
const OPENCODE_RETRY_MAX_ATTEMPTS = 3;
const OPENCODE_RETRY_BASE_DELAY_MS = 250;
const OPENCODE_INTERACTION_TIMEOUT_MS = 5000;
const OPENCODE_SESSION_ABORT_TIMEOUT_MS = 5000;
const OPENCODE_RETRYABLE_ERROR_PATTERNS = [
  'stream disconnected before completion',
  'transport error',
  'network error',
  'error decoding response body',
  'econnreset',
  'etimedout',
  'eai_again',
  'fetch failed',
  'failed to start server on port',
  'timeout waiting for server',
];
type OpenCodeSessionSnapshot = NonNullable<Awaited<ReturnType<OpencodeClient['session']['get']>>['data']>;
type OpenCodeAbortCause = 'timeout' | OpenCodeGuardAbortKind | 'external' | 'prompt' | 'server';

function resolveOpenCodeAbortFailureCategory(
  abortCause: OpenCodeAbortCause | undefined,
): AgentFailureCategory | undefined {
  switch (abortCause) {
    case 'deadline':
      return AGENT_FAILURE_CATEGORIES.PART_TIMEOUT;
    case 'external':
      return AGENT_FAILURE_CATEGORIES.EXTERNAL_ABORT;
    default:
      return undefined;
  }
}

function getToolGuardFailureFingerprint(failure: ToolGuardRecoverableFailure): string {
  return failure.kind === 'edit_conflict_loop' ? failure.signature : failure.fingerprint;
}

let nextProvisionalId = 1;

function rejectedResumeCategory(error: unknown, options: OpenCodeCallOptions): AgentFailureCategory | undefined {
  if (!options.callerManagedSession || options.sessionId === undefined || typeof error !== 'object' || error === null) return undefined;
  if ('_tag' in error && error._tag === 'SessionNotFoundError'
    && 'sessionID' in error && error.sessionID === options.sessionId) {
    return AGENT_FAILURE_CATEGORIES.SESSION_CONTINUATION_UNSUPPORTED;
  }
  return undefined;
}

export async function getOpenCodeSessionSnapshot(
  model: string,
  sessionID: string,
  directory: string,
  apiKey?: string,
  skillsEnabled = false,
): Promise<OpenCodeSessionSnapshot> {
  const { client, release, invalidationSignal } = await acquireOpenCodeClient(
    model,
    apiKey,
    undefined,
    undefined,
    sessionID,
    undefined,
    skillsEnabled,
  );
  try {
    const result = await client.session.get({ sessionID, directory }, { signal: invalidationSignal });
    throwIfSharedServerInvalidated(invalidationSignal);
    if (!result.data) {
      throw new Error(`OpenCode session not found: ${sessionID}`);
    }
    return result.data;
  } finally {
    release();
  }
}

export type OpenCodeSessionMessages = NonNullable<Awaited<ReturnType<OpencodeClient['session']['messages']>>['data']>;

/** Show Rate Limits HTTP status. The provider is 429 return. */
const RATE_LIMIT_STATUS_CODE = 429;

/**
 * An autopsy at the upper limit of RPC. Let's not let the autopsy itself hang and expect another endless wait.
 * (In a test to evaluate on a call, allow you to overwrite from env.)
 */
function resolvePostmortemTimeoutMs(): number {
  const fromEnv = Number(process.env.TAKT_OPENCODE_POSTMORTEM_TIMEOUT_MS);
  return fromEnv > 0 ? fromEnv : 5000;
}

/** statusCode is normalized because it can come with a number or a string. */
function extractStatusCode(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') {
    return undefined;
  }
  const data = (error as { data?: { statusCode?: unknown } }).data;
  const raw = data?.statusCode;
  if (typeof raw === 'number') {
    return raw;
  }
  if (typeof raw === 'string') {
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

/**
 * An ansistant message error is diagnosed last time and returns its contents if you have a rate limit.
 *
 * OpenCode server holds 429 providers in internal retry and takes them to event bus
 * session. error do not release. In silent watchdog added by certified transfer
 * If the session is stopped, we'll check the cause of death here.
 *
 * ”The latest” to determine assistant Only message.sessionId  phase Hey
 * I'm going to use the old 429 that I left behind in the past to re-use the cause of death.
 * Do not misunderstand.
 */
async function postmortemRateLimitError(
  client: OpencodeClient,
  sessionID: string,
  directory: string,
  abortSignal: AbortSignal,
): Promise<{ message: string; classification: RateLimitClass } | undefined> {
  let messages: OpenCodeSessionMessages;
  try {
    const result = await withTimeout(
      (signal) => client.session.messages({ sessionID, directory }, { signal }),
      resolvePostmortemTimeoutMs(),
      'OpenCode rate limit postmortem timed out',
      abortSignal,
    );
    if (!result.data) {
      return undefined;
    }
    messages = result.data;
  } catch (error) {
    if (abortSignal.aborted) throw error;
    // The autopsy itself failed with the RPC error hang.
    log.debug('Rate limit postmortem could not read session messages', {
      sessionID,
      error: sanitizeSensitiveText(getErrorMessage(error)),
    });
    return undefined;
  }

  // If the end isn't an ansistant, then this turnover hasn't been made yet.
  // So let's go back to the past and say that the previous turn of 429 is the cause of death.
  // Last time, an ansistant 429, this time without noise.
  const latestInfo = messages[messages.length - 1]?.info;
  if (latestInfo?.role !== 'assistant') {
    return undefined;
  }
  const error = latestInfo.error;
  if (error === undefined) {
    return undefined;
  }
  const message = extractOpenCodeErrorMessage(error);
  const classification = classifyRateLimitError(message, extractStatusCode(error));
  if (classification !== 'NotRateLimit') {
    return { message: message ?? `HTTP ${RATE_LIMIT_STATUS_CODE} Too Many Requests`, classification };
  }
  return undefined;
}

export async function getOpenCodeSessionMessages(
  model: string,
  sessionID: string,
  directory: string,
  apiKey?: string,
  skillsEnabled = false,
): Promise<OpenCodeSessionMessages> {
  const { client, release, invalidationSignal } = await acquireOpenCodeClient(
    model,
    apiKey,
    undefined,
    undefined,
    sessionID,
    undefined,
    skillsEnabled,
  );
  try {
    const result = await client.session.messages({ sessionID, directory }, { signal: invalidationSignal });
    throwIfSharedServerInvalidated(invalidationSignal);
    if (!result.data) {
      throw new Error(`OpenCode session messages not found: ${sessionID}`);
    }
    return result.data;
  } finally {
    release();
  }
}

function createExternalAbortPromise(
  controller: AbortController,
  externalAbortSignal: AbortSignal | undefined,
): { promise?: Promise<never>; removeListener?: () => void } {
  if (externalAbortSignal === undefined) {
    return {};
  }
  let removeListener: (() => void) | undefined;
  const promise = new Promise<never>((_, reject) => {
    const onExternalAbort = (): void => {
      reject(new Error(OPENCODE_STREAM_ABORTED_MESSAGE));
      controller.abort();
    };
    if (externalAbortSignal.aborted) {
      onExternalAbort();
      return;
    }
    externalAbortSignal.addEventListener('abort', onExternalAbort, { once: true });
    removeListener = () => externalAbortSignal.removeEventListener('abort', onExternalAbort);
  });
  return { promise, removeListener };
}

export function resetSharedServer(): void {
  resetSharedServerPool();
}

let sharedServerExitCleanupRegistered = false;

function registerSharedServerExitCleanup(): void {
  if (sharedServerExitCleanupRegistered) return;
  process.once('exit', resetSharedServer);
  sharedServerExitCleanupRegistered = true;
}

/** The summary grows in proportion to the amount of text, so we wait longer than the interactive RPC. */
async function withTimeout<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  timeoutErrorMessage: string,
  externalAbortSignal?: AbortSignal,
): Promise<T> {
  const controller = new AbortController();
  let timedOut = false;
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(new Error(timeoutErrorMessage));
    }, timeoutMs);
  });
  const externalAbort = createExternalAbortPromise(controller, externalAbortSignal);
  try {
    const operationPromise = operation(controller.signal).catch((error: unknown) => {
      if (timedOut) {
        return new Promise<never>(() => {
          // The timeout promise owns the rejection after aborting the SDK call.
        });
      }
      throw error;
    });
    const racePromises = externalAbort.promise !== undefined
      ? [operationPromise, timeoutPromise, externalAbort.promise]
      : [operationPromise, timeoutPromise];
    return await Promise.race(racePromises);
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
    externalAbort.removeListener?.();
  }
}

async function withAbortSignal<T>(operation: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (signal === undefined) return operation;
  if (signal.aborted) throw new Error(OPENCODE_STREAM_ABORTED_MESSAGE);
  let removeListener: (() => void) | undefined;
  const aborted = new Promise<never>((_, reject) => {
    const onAbort = (): void => reject(new Error(OPENCODE_STREAM_ABORTED_MESSAGE));
    signal.addEventListener('abort', onAbort, { once: true });
    removeListener = () => signal.removeEventListener('abort', onAbort);
  });
  try {
    return await Promise.race([operation, aborted]);
  } finally {
    removeListener?.();
  }
}

function extractOpenCodeErrorMessage(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') {
    return undefined;
  }
  const value = error as { message?: unknown; data?: { message?: unknown }; name?: unknown };
  if (typeof value.message === 'string' && value.message.length > 0) {
    return value.message;
  }
  if (typeof value.data?.message === 'string' && value.data.message.length > 0) {
    return value.data.message;
  }
  if (typeof value.name === 'string' && value.name.length > 0) {
    return value.name;
  }
  return undefined;
}

function stripPromptEcho(
  chunk: string,
  echoState: { remainingPrompts: string[] },
): string {
  if (!chunk) return '';
  if (echoState.remainingPrompts.length === 0) return chunk;

  const matchingPrompts = echoState.remainingPrompts.filter((remainingPrompt) => (
    remainingPrompt.startsWith(chunk) || chunk.startsWith(remainingPrompt)
  ));
  if (matchingPrompts.length === 0) {
    echoState.remainingPrompts = [];
    return chunk;
  }

  const consumedPrompt = matchingPrompts
    .filter((remainingPrompt) => chunk.startsWith(remainingPrompt))
    .sort((a, b) => b.length - a.length)[0];
  if (consumedPrompt !== undefined) {
    const visible = chunk.slice(consumedPrompt.length);
    echoState.remainingPrompts = [];
    return visible;
  }

  echoState.remainingPrompts = matchingPrompts.map((remainingPrompt) => (
    remainingPrompt.slice(chunk.length)
  ));
  return '';
}

function buildPromptEchoCandidates(prompt: string, systemPrompt: string | undefined): string[] {
  const prompts = [prompt];
  if (systemPrompt !== undefined && systemPrompt.length > 0) {
    prompts.unshift(`${systemPrompt}\n\n${prompt}`);
  }

  return Array.from(new Set(prompts)).filter((candidate) => candidate.length > 0);
}

interface GuardIngressState {
  readonly rawOffsets: Map<string, number>;
  readonly partTypes: Map<string, string>;
  readonly pendingPartDeltas: Map<number, BufferedPartDelta>;
  nextPartDeltaSequence: number;
  nextPartDeltaSequenceToFlush: number;
  pendingPartDeltaBytes: number;
  readonly pendingPartDeltaByteLimit: number;
  readonly pendingPartDeltaCountLimit: number;
  readonly pendingPartDeltaLimitReason: 'text_bytes' | 'reasoning_bytes';
  protocolFailure: string | undefined;
  readonly echoState: { remainingPrompts: string[] };
}

interface BufferedPartDelta {
  readonly sequence: number;
  readonly partId: string;
  readonly delta: string;
  readonly bytes: number;
  readonly event: OpenCodeStreamEvent;
}

function bufferPartDelta(
  event: OpenCodeStreamEvent,
  partId: string,
  delta: string,
  state: GuardIngressState,
): void {
  const bytes = Buffer.byteLength(delta, 'utf8');
  if (state.pendingPartDeltas.size >= state.pendingPartDeltaCountLimit) {
    state.protocolFailure = OPENCODE_PENDING_PART_DELTA_LIMIT_PROTOCOL_FAILURE;
    return;
  }
  if (state.pendingPartDeltaBytes + bytes > state.pendingPartDeltaByteLimit) {
    throw new Error(describeOpenCodeStreamTrackingLimitFailure(state.pendingPartDeltaLimitReason));
  }
  const sequence = state.nextPartDeltaSequence;
  state.nextPartDeltaSequence += 1;
  state.pendingPartDeltas.set(sequence, { sequence, partId, delta, bytes, event });
  state.pendingPartDeltaBytes += bytes;
}

function flushResolvedPartDeltas(state: GuardIngressState): OpenCodeStreamEvent[] {
  const events: OpenCodeStreamEvent[] = [];
  while (true) {
    const pending = state.pendingPartDeltas.get(state.nextPartDeltaSequenceToFlush);
    if (pending === undefined) break;
    const partType = state.partTypes.get(pending.partId);
    if (partType === undefined) break;

    state.pendingPartDeltas.delete(pending.sequence);
    state.nextPartDeltaSequenceToFlush += 1;
    state.pendingPartDeltaBytes -= pending.bytes;
    if (partType !== 'text' && partType !== 'reasoning') continue;

    const delta = partType === 'text'
      ? stripPromptEcho(pending.delta, state.echoState)
      : pending.delta;
    events.push({
      ...pending.event,
      properties: {
        ...pending.event.properties,
        partID: pending.partId,
        field: 'text',
        delta,
        guardPartType: partType,
      },
    } as OpenCodeStreamEvent);
  }
  return events;
}

function normalizeGuardIngressEvent(
  event: OpenCodeStreamEvent,
  activeSessionId: string,
  state: GuardIngressState,
): OpenCodeStreamEvent[] {
  if (event.type === 'message.part.updated') {
    const part = event.properties.part as OpenCodePart;
    const normalizedPart = {
      ...part,
      sessionID: typeof part.sessionID === 'string' ? part.sessionID : activeSessionId,
    } as OpenCodePart;
    state.partTypes.set(part.id, part.type);
    if (part.type !== 'text' && part.type !== 'reasoning') {
      return [
        { ...event, properties: { ...event.properties, part: normalizedPart } },
        ...flushResolvedPartDeltas(state),
      ];
    }
    const text = (part as OpenCodeTextPart).text;
    const previous = state.rawOffsets.get(part.id) ?? 0;
    const providedDelta = typeof event.properties.delta === 'string'
      ? event.properties.delta
      : undefined;
    const currentDelta = providedDelta
      ?? (text.length > previous ? text.slice(previous) : '');
    state.rawOffsets.set(part.id, providedDelta === undefined ? text.length : previous + currentDelta.length);
    if (state.pendingPartDeltas.size === 0) {
      const delta = part.type === 'text'
        ? stripPromptEcho(currentDelta, state.echoState)
        : currentDelta;
      return [{
        ...event,
        properties: {
          ...event.properties,
          part: { ...normalizedPart, text: delta },
          delta,
        },
      } as OpenCodeStreamEvent];
    }
    if (currentDelta.length > 0) {
      bufferPartDelta(event, part.id, currentDelta, state);
    }
    const normalizedEvent = {
      ...event,
      properties: {
        ...event.properties,
        part: normalizedPart,
        delta: '',
      },
    } as OpenCodeStreamEvent;
    return [normalizedEvent, ...flushResolvedPartDeltas(state)];
  }
  if (event.type !== 'message.part.delta') return [event];
  const properties = event.properties as Record<string, unknown>;
  if (properties.field !== 'text' || typeof properties.delta !== 'string') return [event];
  const partId = typeof properties.partID === 'string' ? properties.partID : undefined;
  const partType = partId === undefined ? 'text' : state.partTypes.get(partId);
  if (partId !== undefined) {
    state.rawOffsets.set(partId, (state.rawOffsets.get(partId) ?? 0) + properties.delta.length);
  }
  if (partId !== undefined && (partType === undefined || state.pendingPartDeltas.size > 0)) {
    if (properties.delta.length > 0) {
      bufferPartDelta(event, partId, properties.delta, state);
    }
    return flushResolvedPartDeltas(state);
  }
  const delta = partType === 'reasoning'
    ? properties.delta
    : stripPromptEcho(properties.delta, state.echoState);
  return [{
    ...event,
    properties: { ...properties, delta, guardPartType: partType },
  } as OpenCodeStreamEvent];
}

type OpenCodeQuestionOption = {
  label: string;
  description: string;
};

type OpenCodeQuestionInfo = {
  question: string;
  header: string;
  options: OpenCodeQuestionOption[];
  multiple?: boolean;
};

type OpenCodeQuestionAskedProperties = {
  id: string;
  sessionID: string;
  questions: OpenCodeQuestionInfo[];
};

function toQuestionInput(props: OpenCodeQuestionAskedProperties): {
  questions: Array<{
    question: string;
    header?: string;
    options?: Array<{
      label: string;
      description?: string;
    }>;
    multiSelect?: boolean;
  }>;
} {
  return {
    questions: props.questions.map((item) => ({
      question: item.question,
      header: item.header,
      options: item.options.map((opt) => ({
        label: opt.label,
        description: opt.description,
      })),
      multiSelect: item.multiple,
    })),
  };
}

function toQuestionAnswers(
  props: OpenCodeQuestionAskedProperties,
  answers: Record<string, string>,
): Array<Array<string>> {
  return props.questions.map((item) => {
    const key = item.header || item.question;
    const value = answers[key];
    if (!value) return [];
    return [value];
  });
}

function buildPermissionRejectedMessage(permission: string | undefined): string {
  if (permission && permission.length > 0) {
    return `OpenCode permission rejected: ${permission}`;
  }
  return 'OpenCode permission rejected';
}

interface OpenCodeCallState {
  toolGuardRecovery: ReturnType<typeof createToolGuardRecoveryState>;
  maxAttempts: number;
}

const RETRY_ATTEMPT = Symbol('retry-open-code-attempt');

export class OpenCodeAttemptRunner {
  private isRetriableError(message: string, abortCause?: OpenCodeAbortCause): boolean {
    if (abortCause === 'timeout') {
      return true;
    }

    if (abortCause === 'prompt') {
      const lower = message.toLowerCase();
      return OPENCODE_RETRYABLE_ERROR_PATTERNS.some((pattern) => lower.includes(pattern));
    }

    if (abortCause) {
      return false;
    }

    const lower = message.toLowerCase();
    return OPENCODE_RETRYABLE_ERROR_PATTERNS.some((pattern) => lower.includes(pattern));
  }

  private async waitForRetryDelay(
    attempt: number,
    signal?: AbortSignal,
  ): Promise<void> {
    const delayMs = OPENCODE_RETRY_BASE_DELAY_MS * (2 ** Math.max(0, attempt - 1));
    await new Promise<void>((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        if (signal) {
          signal.removeEventListener('abort', onAbort);
        }
        resolve();
      }, delayMs);

      const onAbort = (): void => {
        clearTimeout(timeoutId);
        if (signal) {
          signal.removeEventListener('abort', onAbort);
        }
        reject(new Error(OPENCODE_STREAM_ABORTED_MESSAGE));
      };

      if (signal) {
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener('abort', onAbort, { once: true });
      }
    });
  }

  private buildRateLimitedResponse(
    agentType: string,
    sessionId: string | undefined,
    message: string,
    retryCount: number,
  ): AgentResponse {
    return {
      persona: agentType,
      timestamp: new Date(),
      sessionId,
      ...buildRateLimitedResponseFields('opencode', 'sdk_error', message),
      ...(retryCount > 0 ? { retryCount } : {}),
    };
  }

  /** Call OpenCode with an agent prompt */
  async call(
    agentType: string,
    prompt: string,
    options: OpenCodeCallOptions,
    executionContext: OpenCodeExecutionContext,
  ): Promise<AgentResponse> {
    const callAbortController = new AbortController();
    const abortFromCaller = (): void => callAbortController.abort(options.abortSignal?.reason);
    if (options.abortSignal?.aborted) abortFromCaller();
    else options.abortSignal?.addEventListener('abort', abortFromCaller, { once: true });
    const provisionalKey = `provisional-${nextProvisionalId++}`;
    let guardSuite: OpenCodeGuardSuite | undefined;
    let modelResolutionTimeoutId: ReturnType<typeof setTimeout> | undefined;
    try {
      let model = options.model;
      let variant = options.variant;
      let initialAttemptTimeoutMs: number | undefined;
      if (model === undefined && options.allowDefaultModel === true) {
        const timeoutMs = resolveOpenCodeGuardPolicy(options.guards, 'standard').callTimeoutMs;
        const startedAt = Date.now();
        const resolutionTimeout = new AbortController();
        let timedOut = false;
        modelResolutionTimeoutId = setTimeout(() => {
          timedOut = true;
          resolutionTimeout.abort(new Error(createPartTimeoutReason(timeoutMs)));
        }, timeoutMs);
        const resolutionSignal = AbortSignal.any([callAbortController.signal, resolutionTimeout.signal]);
        let modelSelection: { providerID: string; modelID: string; variant?: string } | undefined;
        let lastError: unknown;
        let resolutionAttempt = 0;
        for (resolutionAttempt = 1; resolutionAttempt <= OPENCODE_RETRY_MAX_ATTEMPTS; resolutionAttempt++) {
          try {
            const acquired = await acquireOpenCodeClient(
              undefined,
              options.opencodeApiKey,
              options.childProcessEnv,
              resolutionSignal,
              `model-selection-${provisionalKey}`,
              options.preparedMcp,
              options.skillsEnabled,
              executionContext,
              options.externalDirectoryAllowlist,
              undefined, options.workspaceAccess, options.readonlyDirectories,
            );
            try {
              const signal = AbortSignal.any([resolutionSignal, acquired.invalidationSignal]);
              const resolveModel = acquired.client.resolveModel;
              if (resolveModel === undefined) throw new Error('OpenCode transport cannot resolve a runtime default model');
              modelSelection = await resolveModel.call(acquired.client, {
                directory: options.cwd,
                ...(options.sessionId === undefined ? {} : { sessionID: options.sessionId }),
                agent: selectTaktAgent(options),
              }, { signal });
              throwIfSharedServerInvalidated(acquired.invalidationSignal);
            } finally {
              acquired.release();
            }
            break;
          } catch (error) {
            lastError = error;
            if (options.callerManagedSession || timedOut || callAbortController.signal.aborted || !this.isRetriableError(getErrorMessage(error), 'prompt') || resolutionAttempt === OPENCODE_RETRY_MAX_ATTEMPTS) {
              break;
            }
            try {
              await this.waitForRetryDelay(resolutionAttempt, resolutionSignal);
            } catch {
              break;
            }
          }
        }
        clearTimeout(modelResolutionTimeoutId);
        modelResolutionTimeoutId = undefined;
        if (modelSelection === undefined) {
          const failureCategory = timedOut
            ? AGENT_FAILURE_CATEGORIES.PART_TIMEOUT
            : callAbortController.signal.aborted
              ? AGENT_FAILURE_CATEGORIES.EXTERNAL_ABORT
              : rejectedResumeCategory(lastError, options);
          const message = timedOut
            ? createPartTimeoutReason(timeoutMs)
            : callAbortController.signal.aborted
              ? OPENCODE_STREAM_ABORTED_MESSAGE
              : sanitizeSensitiveTextWithKnownValues(getErrorMessage(lastError), [
                { opencodeApiKey: options.opencodeApiKey },
                options.childProcessEnv,
              ]);
          return {
            persona: agentType,
            status: 'error',
            content: message,
            error: message,
            timestamp: new Date(),
            sessionId: options.sessionId,
            ...(failureCategory === undefined ? {} : { failureCategory }),
            ...(resolutionAttempt > 1 ? { retryCount: Math.min(resolutionAttempt - 1, OPENCODE_RETRY_MAX_ATTEMPTS - 1) } : {}),
          };
        }
        model = `${modelSelection.providerID}/${modelSelection.modelID}`;
        variant ??= modelSelection.variant;
        initialAttemptTimeoutMs = timeoutMs - (Date.now() - startedAt);
        if (initialAttemptTimeoutMs <= 0) {
          const message = createPartTimeoutReason(timeoutMs);
          return {
            persona: agentType,
            status: 'error',
            content: message,
            error: message,
            timestamp: new Date(),
            sessionId: options.sessionId,
            failureCategory: AGENT_FAILURE_CATEGORIES.PART_TIMEOUT,
          };
        }
      }

      if (callAbortController.signal.aborted) {
        const message = OPENCODE_STREAM_ABORTED_MESSAGE;
        return {
          persona: agentType,
          status: 'error',
          content: message,
          error: message,
          timestamp: new Date(),
          sessionId: options.sessionId,
          failureCategory: AGENT_FAILURE_CATEGORIES.EXTERNAL_ABORT,
        };
      }

      if (model === undefined) throw new Error('OpenCode model is required');
      const parsedModel = parseProviderModel(model, 'OpenCode model');
      const resolvedModel = `${parsedModel.providerID}/${parsedModel.modelID}`;
      guardSuite = resolveOpenCodeGuardSuite(options.guards, resolvedModel, undefined, initialAttemptTimeoutMs);
      const activeGuardSuite = guardSuite;
      log.debug('Resolved OpenCode guard policy', {
        model: resolvedModel,
        profile: activeGuardSuite.profile,
        enabledGuardIds: activeGuardSuite.enabledGuardIds,
        callTimeoutMs: activeGuardSuite.policy.callTimeoutMs,
        messageCycleBudget: activeGuardSuite.policy.messageCycleBudget,
        exactToolRepeatLimit: activeGuardSuite.policy.exactToolRepeatLimit,
        streamEventLimit: activeGuardSuite.policy.streamEventLimit,
        streamLimits: activeGuardSuite.policy.streamLimits,
      });
      activeGuardSuite.startCall((failure) => callAbortController.abort(new Error(failure.verdict.reason)));
      const guardedOptions: OpenCodeCallOptions & { abortSignal: AbortSignal; model: string } = {
        ...options,
        model: resolvedModel,
        ...(variant === undefined ? {} : { variant }),
        abortSignal: callAbortController.signal,
      };
      const callState: OpenCodeCallState = {
        toolGuardRecovery: createToolGuardRecoveryState(activeGuardSuite.policy.toolGuard.editCorrectionLimit),
        maxAttempts: OPENCODE_RETRY_MAX_ATTEMPTS,
      };
      for (let attempt = 1; attempt <= callState.maxAttempts; attempt++) {
        guardedOptions.onActivity?.({ kind: 'attempt_started' });
        const result = await this.runAttempt(
          agentType,
          prompt,
          guardedOptions,
          attempt,
          provisionalKey,
          activeGuardSuite,
          callState,
          executionContext,
        );
        if (result !== RETRY_ATTEMPT) return result;
      }
      throw new Error('Unreachable: OpenCode retry loop exhausted without returning');
    } finally {
      if (modelResolutionTimeoutId !== undefined) clearTimeout(modelResolutionTimeoutId);
      guardSuite?.stopCall();
      options.abortSignal?.removeEventListener('abort', abortFromCaller);
    }
  }

  private async runAttempt(
    agentType: string,
    prompt: string,
    options: OpenCodeCallOptions & { abortSignal: AbortSignal; model: string },
    attempt: number,
    provisionalKey: string,
  guardSuite: OpenCodeGuardSuite,
  callState: OpenCodeCallState,
  executionContext: OpenCodeExecutionContext,
  ): Promise<AgentResponse | typeof RETRY_ATTEMPT> {
  const streamAbortController = new AbortController();
  let timeoutMessage = OPENCODE_STREAM_ABORTED_MESSAGE;
  let abortCause: OpenCodeAbortCause | undefined;
  let diagRef: StreamDiagnostics | undefined;
  let release: (() => void) | undefined;
  let opencodeApiClient: OpencodeClient | undefined;
  let sessionLifecycle: OpenCodeSessionLifecycle | undefined;
  let compactionStop: Promise<OpenCodeSessionStopResult> | undefined;
  let serverInvalidationError: OpenCodeSharedServerInvalidationError | undefined;
  let removeServerInvalidationListener: (() => void) | undefined;
  let pendingResultEmission: {
    success: boolean;
    content: string;
    sessionId: string;
  } | undefined;
  let pendingCompletion: {
    reason: 'normal' | 'timeout' | 'abort' | 'error';
    detail?: string;
  } | undefined;
  let finalizationInvalidationError: OpenCodeSharedServerInvalidationError | undefined;
  let attemptCleanupError: AggregateError | undefined;
  let rateLimitClass: RateLimitClass = 'NotRateLimit';
  let toolExecutionObserved = false;
  // tool-loop connection att resumes the previous session
  // One correction within the same session.
  const pendingToolGuardCorrection = callState.toolGuardRecovery.pendingCorrection;
  if (pendingToolGuardCorrection !== undefined) {
    callState.toolGuardRecovery = clearToolGuardPendingCorrection(callState.toolGuardRecovery);
  }
  let sessionId: string | undefined = pendingToolGuardCorrection !== undefined
    ? pendingToolGuardCorrection.sessionId
    : callState.toolGuardRecovery.freshSessionUsed ? undefined : options.sessionId;
  let promptCompletion: Promise<unknown> | undefined;
  let promptCompletionWait: Promise<void> | undefined;
  let promptError: string | undefined;
  let resumeFailureCategory: AgentFailureCategory | undefined;
  const attemptSensitiveSources: unknown[] = [
    { opencodeApiKey: options.opencodeApiKey },
    options.childProcessEnv,
  ];
  const state = createStreamTrackingState(guardSuite.policy.streamLimits, guardSuite.sensitiveValues);
  for (const source of attemptSensitiveSources) guardSuite.sensitiveValues.collect(source);
  const isTrackingLimitFailureMessage = (message: string): boolean => (
    message === OPENCODE_STREAM_TRACKING_LIMIT_MESSAGE
    || message === describeOpenCodeStreamTrackingLimitFailure('event_count')
    || message === describeOpenCodeStreamTrackingLimitFailure('tracked_id_count')
    || message === describeOpenCodeStreamTrackingLimitFailure('text_bytes')
    || message === describeOpenCodeStreamTrackingLimitFailure('reasoning_bytes')
  );

  const sanitizeAttemptError = (message: string): string => (
    isTrackingLimitFailureMessage(message)
      ? message
      : sanitizeSensitiveTextWithKnownValues(message, state.sensitiveSources)
  );
  const interactionTimeoutMs = options.interactionTimeoutMs ?? OPENCODE_INTERACTION_TIMEOUT_MS;
  const promptCompletionTimeoutMessage = 'OpenCode prompt completion timed out';

  const awaitPromptCompletion = (): Promise<void> => {
    if (!promptCompletion) {
      return Promise.resolve();
    }

    promptCompletionWait ??= (async () => {
      try {
        await withTimeout(
          () => promptCompletion!,
          interactionTimeoutMs,
          promptCompletionTimeoutMessage,
          options.abortSignal,
        );
      } catch (error) {
        promptError ??= getErrorMessage(error);
      }
    })();
    return promptCompletionWait;
  };

  const throwIfServerInvalidated = (): void => {
    if (serverInvalidationError !== undefined) {
      throw serverInvalidationError;
    }
  };

  const currentServerInvalidationError = (): OpenCodeSharedServerInvalidationError | undefined => (
    serverInvalidationError
  );

  const buildAttemptErrorResponse = (error: unknown): AgentResponse => {
    const errorMessage = sanitizeAttemptError(getErrorMessage(error));
    const failureCategory = resolveOpenCodeAbortFailureCategory(abortCause);
    return {
      persona: agentType,
      status: 'error',
      content: errorMessage,
      error: errorMessage,
      timestamp: new Date(),
      sessionId,
      ...(failureCategory === undefined ? {} : { failureCategory }),
      ...(attempt > 1 ? { retryCount: attempt - 1 } : {}),
    };
  };

  const buildServerInvalidationResponse = (
    invalidationError: OpenCodeSharedServerInvalidationError,
  ): AgentResponse => buildAttemptErrorResponse(invalidationError);

  const combineAttemptAndCleanupErrors = (attemptError: unknown, cleanupError: unknown): AggregateError => {
    return new AggregateError(
      [attemptError, cleanupError],
      `OpenCode attempt and session cleanup failed: ${getErrorMessage(attemptError)}; ${getErrorMessage(cleanupError)}`,
    );
  };

  const scheduleResultEmission = (
    success: boolean,
    content: string,
    resultSessionId: string,
  ): void => {
    pendingResultEmission = {
      success,
      content: success ? content : sanitizeAttemptError(content),
      sessionId: resultSessionId,
    };
  };

  const onExternalAbort = (): void => {
    const guardFailure = guardSuite.getCallFailure();
    abortCause = guardFailure?.verdict.abortKind ?? 'external';
    streamAbortController.abort(options.abortSignal?.reason);
  };

  if (options.abortSignal) {
    if (options.abortSignal.aborted) {
      onExternalAbort();
    } else {
      options.abortSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const throwIfCallAborted = (): void => {
    if (!options.abortSignal?.aborted) return;
    const failure = guardSuite.getCallFailure();
    throw new Error(failure?.verdict.reason ?? OPENCODE_STREAM_ABORTED_MESSAGE);
  };

  const handleRateLimitFailure = async (
    message: string,
    classification: RateLimitClass,
    failedSessionId: string | undefined,
  ): Promise<AgentResponse | typeof RETRY_ATTEMPT> => {
    throwIfCallAborted();
    throwIfServerInvalidated();
    if (!options.callerManagedSession && compactionStop === undefined && classification === 'Transient' && !toolExecutionObserved && attempt < OPENCODE_RETRY_MAX_ATTEMPTS) {
      await this.waitForRetryDelay(attempt, options.abortSignal);
      throwIfCallAborted();
      throwIfServerInvalidated();
      return RETRY_ATTEMPT;
    }
    const response = this.buildRateLimitedResponse(agentType, failedSessionId,
      sanitizeAttemptError(message), attempt - 1);
    if (failedSessionId) scheduleResultEmission(false, response.error ?? response.content, failedSessionId);
    throwIfServerInvalidated();
    return response;
  };

  guardSuite.startAttempt((failure) => {
    if (streamAbortController.signal.aborted) return;
    timeoutMessage = failure.verdict.reason;
    log.warn(failure.verdict.reason, { sessionId, model: options.model });
    abortCause = 'timeout';
    streamAbortController.abort(new Error(failure.verdict.reason));
  });

  let attemptResult: AgentResponse | typeof RETRY_ATTEMPT;
  try {
    attemptResult = await (async (): Promise<AgentResponse | typeof RETRY_ATTEMPT> => {
  try {
    log.debug('Starting OpenCode session', {
      agentType,
      model: options.model,
      hasSystemPrompt: !!options.systemPrompt,
      attempt,
    });

    const diag = createStreamDiagnostics('opencode-sdk', { agentType, model: options.model, attempt });
    diagRef = diag;

    const parsedModel = parseProviderModel(options.model, 'OpenCode model');
    const fullModel = `${parsedModel.providerID}/${parsedModel.modelID}`;

    let acquired = await acquireOpenCodeClient(
      fullModel,
      options.opencodeApiKey,
      options.childProcessEnv,
      options.abortSignal,
      sessionId ?? provisionalKey,
      options.preparedMcp,
      options.skillsEnabled,
      executionContext,
      options.externalDirectoryAllowlist,
      options.contextWindow,
      options.workspaceAccess,
      options.readonlyDirectories,
    );
    throwIfCallAborted();
    registerSharedServerExitCleanup();
    const onServerInvalidated = (): void => {
      serverInvalidationError = sharedServerInvalidationError(acquired.invalidationSignal);
      if (!streamAbortController.signal.aborted) {
        abortCause = 'server';
        streamAbortController.abort(serverInvalidationError);
      }
    };
    if (acquired.invalidationSignal.aborted) {
      onServerInvalidated();
    } else {
      acquired.invalidationSignal.addEventListener('abort', onServerInvalidated, { once: true });
      removeServerInvalidationListener = () => {
        acquired.invalidationSignal.removeEventListener('abort', onServerInvalidated);
      };
    }
    opencodeApiClient = acquired.client;
    release = acquired.release;
    throwIfServerInvalidated();
    if (streamAbortController.signal.aborted) {
      release();
      release = undefined;
      throw new Error(OPENCODE_STREAM_ABORTED_MESSAGE);
    }
    // Permission replies accept approved server namespaces. The wire prompt uses
    // concrete tool IDs resolved by the transport.
    const allowedMcpPermissions = options.allowedMcpTools === undefined && options.allowedMcpServers === undefined
      ? undefined
      : [...(options.allowedMcpTools ?? []), ...(options.allowedMcpServers ?? []).map(toOpenCodeMcpServerPermission)];
    const permissionRuleset = buildOpenCodePermissionRuleset(
      options.permissionMode,
      options.networkAccess,
      options.allowedTools,
      allowedMcpPermissions,
    );
    const appliedPermissionRuleset = sessionId === undefined;
    const sessionPermission = buildOpenCodeSessionPermission(
      options.permissionMode,
      options.networkAccess,
      options.allowedTools,
      allowedMcpPermissions,
      options.strictToolAllowlist,
      options.externalDirectoryAllowlist,
      options.workspaceAccess?.directories,
      options.readonlyDirectories,
    );
    if (sessionId === undefined) {
      throwIfCallAborted();
      const sessionResult = await opencodeApiClient.session.create({
        directory: options.cwd,
      }, { signal: streamAbortController.signal });
      throwIfCallAborted();

      sessionId = sessionResult.data?.id;
      if (!sessionId) {
        throw new Error('Failed to create OpenCode session');
      }
      throwIfServerInvalidated();

      if (provisionalKey !== undefined) {
        const realAcquired = await acquired.acquireSession(
          sessionId,
          options.abortSignal,
        );
        throwIfCallAborted();
        release!();
        acquired = realAcquired;
        opencodeApiClient = realAcquired.client;
        release = realAcquired.release;
        throwIfServerInvalidated();
      }
    }

    const activeSessionId = sessionId;
    if (activeSessionId === undefined) {
      throw new Error('OpenCode session ID is required');
    }
    sessionLifecycle = createOpenCodeSessionLifecycle({
      client: opencodeApiClient,
      sessionId: activeSessionId,
      directory: options.cwd,
      abortTimeoutMs: OPENCODE_SESSION_ABORT_TIMEOUT_MS,
      invalidateServer: acquired.invalidate,
    });

    const { stream } = await opencodeApiClient.event.subscribe(
      { directory: options.cwd, sessionID: activeSessionId },
      { signal: streamAbortController.signal },
    );
    throwIfCallAborted();
    diag.onConnected();
    if (appliedPermissionRuleset) {
      emitPermissionSummary(options.onStream, {
        sessionId: activeSessionId,
        ...(options.permissionMode !== undefined ? { permissionMode: options.permissionMode } : {}),
        ...(options.allowedTools !== undefined ? { allowedTools: options.allowedTools } : {}),
        ...(options.networkAccess !== undefined ? { networkAccess: options.networkAccess } : {}),
        resolvedPermissions: sessionPermission,
      });
    }

    const agentName = selectTaktAgent(options);
    // OpenCode persists the last explicit tools map on the session, so
    // every prompt sends the full map for its own phase (see
    // buildOpenCodePromptTools).
    const promptTools = buildOpenCodePromptTools(
      options.permissionMode,
      options.networkAccess,
      options.allowedTools,
      options.allowedMcpTools,
      options.strictToolAllowlist,
      options.readonlyDirectories,
    );
    promptTools.skill = options.disableSkills !== true && options.skillsEnabled === true;
    log.debug('Selecting OpenCode agent', {
      agentName,
      allowedTools: options.allowedTools,
      promptTools,
    });
    const basePromptText = options.outputSchema === undefined
      ? prompt
      : buildStructuredJsonSchemaInstruction(prompt, options.outputSchema, options.language ?? 'en');
    // tool-guidd recoupert:
    // The original prompt will not be rescinded because it is the same session.
    //   I'll send only direct instructions.
    // - Freesh session:
    //   The original prompt will be wrapped in an indentation that contains the results, permissions, and read-instruments.
    const promptText = pendingToolGuardCorrection !== undefined
      ? pendingToolGuardCorrection.prompt
      : callState.toolGuardRecovery.freshSessionUsed && callState.toolGuardRecovery.freshReason !== undefined
        ? buildToolGuardRetryPrompt(basePromptText, callState.toolGuardRecovery.freshReason)
        : basePromptText;
    const promptPayload: Parameters<OpencodeClient['session']['promptAsync']>[0] = {
      workspaceAccess: options.workspaceAccess,
      allowConfiguredMcpTools: options.allowedTools === undefined && options.permissionMode !== 'readonly',
      allowedMcpServers: options.allowedMcpServers,
      externalDirectoryAllowlist: options.externalDirectoryAllowlist,
      readonlyDirectories: options.readonlyDirectories,
      sessionID: activeSessionId,
      directory: options.cwd,
      model: parsedModel,
      tools: promptTools,
      agent: agentName,
      ...(options.variant !== undefined ? { variant: options.variant } : {}),
      ...(options.systemPrompt !== undefined ? { system: options.systemPrompt } : {}),
      parts: [{ type: 'text' as const, text: promptText }],
    };
    throwIfCallAborted();
    sessionLifecycle.markPromptSent();
    promptCompletion = opencodeApiClient.session.promptAsync(promptPayload, {
      signal: streamAbortController.signal,
    }).catch((error) => {
      promptError = getErrorMessage(error);
      resumeFailureCategory = rejectedResumeCategory(error, options);
      if (!streamAbortController.signal.aborted) {
        rateLimitClass = classifyRateLimitError(promptError, extractStatusCode(error));
        abortCause = 'prompt';
        streamAbortController.abort();
      }
    });

    emitInit(options.onStream, options.model, activeSessionId);

    let content = '';
    let success = true;
    let capturedStructuredOutput: Record<string, unknown> | undefined;
    let failureMessage = '';
    // We're going to have to use this call to make sure that it doesn't fire.
    // Leave the tool name you were targeting.
    // So we're going to go through a couple of examples of how to do this.
    // Use it in both cases.
    let unavailableLoopServerTools: readonly string[] | undefined;
    let toolGuardFailure: ToolGuardRecoverableFailure | undefined;
    let idleConfirmed = false;
    const guardIngressState: GuardIngressState = {
      rawOffsets: new Map<string, number>(),
      partTypes: new Map<string, string>(),
      pendingPartDeltas: new Map<number, BufferedPartDelta>(),
      nextPartDeltaSequence: 0,
      nextPartDeltaSequenceToFlush: 0,
      pendingPartDeltaBytes: 0,
      pendingPartDeltaByteLimit: Math.max(
        guardSuite.policy.streamLimits.textByteLimit,
        guardSuite.policy.streamLimits.reasoningByteLimit,
      ),
      // Deta doesn't count the number of structural events, but preserves the whole event while it is still unconfirmed.
      // If you have the same upper bound as a structural event, you can also suppress the element overhead as well as the upper byte limit of the payload.
      pendingPartDeltaCountLimit: guardSuite.policy.streamEventLimit,
      pendingPartDeltaLimitReason: guardSuite.policy.streamLimits.reasoningByteLimit
        >= guardSuite.policy.streamLimits.textByteLimit
        ? 'reasoning_bytes'
        : 'text_bytes',
      protocolFailure: undefined,
      echoState: { remainingPrompts: buildPromptEchoCandidates(promptText, options.systemPrompt) },
    };
    const textContentParts = new Map<string, string>();

    const consumeTextDelta = (partId: string, visibleDelta: string): void => {
      if (visibleDelta) {
        writeSensitiveText(state, 'text', partId, visibleDelta, options.onStream);
        const previous = textContentParts.get(partId) ?? '';
        textContentParts.set(partId, `${previous}${visibleDelta}`);
      }
    };

    const consumeReasoningDelta = (partId: string, rawDelta: string): boolean => {
      if (!rawDelta) return true;
      if (!trackOpenCodeReasoningBytes(state, rawDelta)) return false;
      for (const chunk of state.pendingResponseChunks) if (chunk.partId === partId) chunk.kind = 'thinking';
      writeSensitiveText(state, 'thinking', partId, rawDelta, options.onStream);
      const prevOffset = state.thinkingOffsets.get(partId) ?? 0;
      const nextOffset = prevOffset + rawDelta.length;
      state.thinkingOffsets.set(partId, nextOffset);
      return true;
    };

    // So let's go back to our browser and see what we can do.
    // (If SDK doesn't respect signar, hold on forever)
    // Run the emeritator and absort, and be sure to get out of there in timer fire.
    const streamIterator = (stream as AsyncIterable<unknown>)[Symbol.asyncIterator]();
    const streamAborted = new Promise<never>((_, reject) => {
      streamAbortController.signal.addEventListener('abort', () => {
        const message = abortCause === 'deadline'
          ? guardSuite.getCallFailure()?.verdict.reason ?? OPENCODE_STREAM_ABORTED_MESSAGE
          : abortCause === 'timeout'
            ? timeoutMessage
            : OPENCODE_STREAM_ABORTED_MESSAGE;
        reject(new Error(message));
      }, { once: true });
    });
    streamAborted.catch(() => { /* race prevent unprocessed refusal on the loser side */ });

    let streamConsumptionError: unknown;
    const normalizedEventQueue: OpenCodeStreamEvent[] = [];
    try {
    while (true) {
      if (streamAbortController.signal.aborted) break;
      if (normalizedEventQueue.length === 0) {
        let iteration: IteratorResult<unknown>;
        try {
          iteration = await Promise.race([streamIterator.next(), streamAborted]);
          throwIfCallAborted();
        } catch (raceError) {
          if (streamAbortController.signal.aborted) break;
          throw raceError;
        }
        if (iteration.done) break;
        const rawEvent = iteration.value as OpenCodeStreamEvent;

        // I'm not going to handle events where I can't confirm my return to active session.
        // So, I'm going to show you a couple of examples of how this works.
        // We're going to go through the text/vaol update in our brother session.
        // Even unaccounted events will be contaminated.
        // Not used.
        const eventSessionId = extractEventSessionId(rawEvent);
        if (eventSessionId !== activeSessionId) {
          continue;
        }
        normalizedEventQueue.push(
          ...normalizeGuardIngressEvent(rawEvent, activeSessionId, guardIngressState),
        );
        if (guardIngressState.protocolFailure !== undefined) {
          success = false;
          failureMessage = guardIngressState.protocolFailure;
          break;
        }
        if (normalizedEventQueue.length === 0) continue;
      }
      const sseEvent = normalizedEventQueue.shift();
      if (sseEvent === undefined) continue;
      const guardResult = guardSuite.onEvent(sseEvent);
      for (const anomaly of guardResult.anomalies) {
        log.warn(anomaly.verdict.reason, { sessionId: activeSessionId, guardId: anomaly.guardId });
      }
      if (guardResult.failure !== undefined) {
        success = false;
        failureMessage = guardResult.failure.verdict.reason;
        const recoveryFailure = guardResult.failure.recoveryFailure;
        if (recoveryFailure !== undefined) {
          const part = sseEvent.type === 'message.part.updated'
            ? sseEvent.properties.part as OpenCodePart
            : undefined;
          const toolPart = part?.type === 'tool' ? part as OpenCodeToolPart : undefined;
          toolGuardFailure = toolPart === undefined
            ? recoveryFailure
            : sanitizeToolGuardFailure(recoveryFailure, toolPart.tool, toolPart.state.input);
          failureMessage = toolGuardFailure.message;
          if (toolGuardFailure.kind === 'unavailable_tool_loop') {
            unavailableLoopServerTools = parseServerAvailableTools(toolGuardFailure.message);
          }
        }
        diag.onStreamError(sseEvent.type, failureMessage);
        break;
      }
      diag.onFirstEvent(sseEvent.type);
      diag.onEvent(sseEvent.type);
      if (sseEvent.type === 'message.part.updated') {
        const props = sseEvent.properties as { part: OpenCodePart; delta?: string };
        const part = props.part;
        const delta = props.delta;

        if (part.type === 'text') {
          const textPart = part as OpenCodeTextPart;
          consumeTextDelta(textPart.id, delta ?? textPart.text);
          continue;
        }

        if (part.type === 'reasoning') {
          const reasoningPart = part as {
            id: string;
            text: string;
          };
          const reasoningDelta = delta
            ?? reasoningPart.text.slice(state.thinkingOffsets.get(reasoningPart.id) ?? 0);
          if (!consumeReasoningDelta(reasoningPart.id, reasoningDelta)) {
            success = false;
            failureMessage = describeOpenCodeStreamTrackingLimitFailure(state.trackingLimitReason);
            diag.onStreamError(sseEvent.type, failureMessage);
            break;
          }
          continue;
        }

        if (part.type === 'tool') {
          toolExecutionObserved = true;
          textContentParts.clear();
          const toolPart = part as OpenCodeToolPart;
          const rejection = extractOpenCodeToolRejection(toolPart);
          // onStream(→ provider event logging When enabled *-provider-events.jsonl
          // It doesn't even work on the raw error statement. It's masked.
          // Copy downstream Pass to ()onStream not for live display
          // (including persistent route).
          let partForDownstream: OpenCodePart = part;
          if (rejection !== undefined) {
            // Leave the argument for the failed tool call. Error sentences alone
            // I'm going to give you a couple of examples.
            // I can't later identify the hallucinogenic path, the tool body conflict).
            // Input/ error masks to retain classified information without processing.
            // We're going to have to do something about this. We're going to have to do something about this.
            // Since then downstream only contains masked strings.
            const maskedError = sanitizeSensitiveTextWithKnownValues(
              maskOpenCodeToolContentInText(rejection.error, toolPart.tool, toolPart.state.input),
              toolPart.state.input,
            );
            if (toolPart.state.status === 'error') {
              partForDownstream = {
                ...toolPart,
                state: { ...toolPart.state, error: maskedError },
              } as OpenCodePart;
            }
            log.debug('OpenCode tool call failed', {
              tool: rejection.tool,
              callId: toolPart.callID || toolPart.id,
              error: sanitizeSensitiveText(maskedError),
              input: sanitizeToolCallInputForLogging(toolPart.tool, toolPart.state.input),
            });
          }
          if (!handlePartUpdated(partForDownstream, delta, options.onStream, state)) {
            success = false;
            failureMessage = describeOpenCodeStreamTrackingLimitFailure(state.trackingLimitReason);
            diag.onStreamError(sseEvent.type, failureMessage);
            break;
          }
          continue;
        }

        if (!handlePartUpdated(part, delta, options.onStream, state)) {
          success = false;
          failureMessage = describeOpenCodeStreamTrackingLimitFailure(state.trackingLimitReason);
          diag.onStreamError(sseEvent.type, failureMessage);
          break;
        }
        continue;
      }

      if (sseEvent.type === 'message.part.delta') {
        const deltaProps = sseEvent.properties as {
          sessionID: string;
          partID: string;
          field: string;
          delta: string;
          guardPartType?: string;
        };
        if (deltaProps.field === 'text' && deltaProps.delta) {
          const partType = deltaProps.guardPartType;
          if (partType === 'reasoning') {
            if (!consumeReasoningDelta(deltaProps.partID, deltaProps.delta)) {
              success = false;
              failureMessage = describeOpenCodeStreamTrackingLimitFailure(state.trackingLimitReason);
              diag.onStreamError(sseEvent.type, failureMessage);
              break;
            }
          } else if (partType === 'text' || partType === undefined) {
            consumeTextDelta(deltaProps.partID, deltaProps.delta);
          }
        }
        continue;
      }

      if (sseEvent.type === 'permission.asked') {
        const permProps = sseEvent.properties as {
          id: string;
          sessionID: string;
          permission?: string;
          patterns?: string[];
          always?: string[];
        };
        if (permProps.sessionID === activeSessionId) {
          try {
            throwIfCallAborted();
            let reply = resolveOpenCodePermissionReply(
              options.permissionMode,
              permProps.permission,
              options.allowedTools !== undefined ? permissionRuleset : undefined,
            );
            if (permProps.permission === 'external_directory' && options.workspaceAccess !== undefined) {
              reply = isOpenCodeManagerExternalDirectoryRequestAllowed(permProps.patterns ?? [], [
                ...normalizeOpenCodeWorkspaceDirectories(options.workspaceAccess.directories),
                ...normalizeOpenCodeExternalDirectories(options.externalDirectoryAllowlist),
                ...normalizeOpenCodeExternalDirectories(options.readonlyDirectories),
              ], await resolveOpenCodeManagerAccess(options.workspaceAccess.directories)) ? 'once' : 'reject';
            }
            if (permProps.permission === 'skill') {
              reply = 'reject';
              if (promptTools.skill === true
                && (options.onPermissionRequest !== undefined || options.onSkillPermissionRequest !== undefined)) {
                const explicitHandler = options.onPermissionRequest;
                const skillHandler = options.onSkillPermissionRequest;
                const patterns = permProps.patterns ?? [];
                if (streamAbortController.signal.aborted) {
                  throw new Error(OPENCODE_STREAM_ABORTED_MESSAGE);
                }
                const allowed = await withAbortSignal(
                  explicitHandler !== undefined
                    ? explicitHandler({ toolName: 'skill', input: { patterns } }).then((decision) => decision.behavior === 'allow')
                    : skillHandler!({ patterns }, streamAbortController.signal),
                  streamAbortController.signal,
                );
                throwIfCallAborted();
                if (streamAbortController.signal.aborted) {
                  throw new Error(OPENCODE_STREAM_ABORTED_MESSAGE);
                }
                if (allowed) reply = 'once';
              }
            }
            flushSensitiveTextStreams(options.onStream, state);
            emitPermissionAsked(options.onStream, {
              requestId: permProps.id,
              sessionId: permProps.sessionID,
              permission: permProps.permission ?? '',
              patterns: Array.isArray(permProps.patterns) ? permProps.patterns : [],
              always: Array.isArray(permProps.always) ? permProps.always : [],
              reply,
            });
            await withTimeout(
              (signal) => opencodeApiClient!.permission.reply({
                sessionID: activeSessionId,
                requestID: permProps.id,
                directory: options.cwd,
                reply,
              }, { signal }),
              interactionTimeoutMs,
              'OpenCode permission reply timed out',
              options.abortSignal,
            );
            throwIfCallAborted();
            if (reply === 'reject') {
              // A rejected permission is a per-tool failure, not a fatal
              // one: OpenCode returns the rejection to the model as a tool
              // error and generation continues (verified against a live
              // server). Aborting here used to turn a single stray
              // out-of-workspace access into a whole-step failure.
              log.info(
                sanitizeSensitiveText(buildPermissionRejectedMessage(permProps.permission)),
                sanitizeSensitiveValue({
                  permission: permProps.permission,
                  patterns: permProps.patterns,
                  always: permProps.always,
                }),
              );
            }
          } catch (e) {
            success = false;
            failureMessage = getErrorMessage(e);
            break;
          }
        }
        continue;
      }

      if (sseEvent.type === 'question.asked') {
        const questionProps = sseEvent.properties as OpenCodeQuestionAskedProperties;
        if (questionProps.sessionID === activeSessionId) {
          const rejectQuestion = (): Promise<unknown> =>
            withTimeout(
              (signal) => opencodeApiClient!.question.reject({
                requestID: questionProps.id,
                directory: options.cwd,
              }, { signal }),
              interactionTimeoutMs,
              'OpenCode question reject timed out',
              options.abortSignal,
            );

          if (!options.onAskUserQuestion) {
            try {
              throwIfCallAborted();
              await rejectQuestion();
              throwIfCallAborted();
            } catch (e) {
              success = false;
              failureMessage = getErrorMessage(e);
              break;
            }
            continue;
          }

          try {
            throwIfCallAborted();
            const answers = await withAbortSignal(
              options.onAskUserQuestion(toQuestionInput(questionProps)),
              options.abortSignal,
            );
            throwIfCallAborted();
            await withTimeout(
              (signal) => opencodeApiClient!.question.reply({
                requestID: questionProps.id,
                directory: options.cwd,
                answers: toQuestionAnswers(questionProps, answers),
              }, { signal }),
              interactionTimeoutMs,
              'OpenCode question reply timed out',
              options.abortSignal,
            );
            throwIfCallAborted();
          } catch (e) {
            if (e instanceof AskUserQuestionDeniedError) {
              try {
                throwIfCallAborted();
                await rejectQuestion();
                throwIfCallAborted();
              } catch (rejectErr) {
                success = false;
                failureMessage = getErrorMessage(rejectErr);
                break;
              }
            } else {
              success = false;
              failureMessage = getErrorMessage(e);
              break;
            }
          }
        }
        continue;
      }

      if (sseEvent.type === 'message.updated') {
        const messageProps = sseEvent.properties as {
          info?: {
            sessionID?: string;
            role?: 'assistant' | 'user';
            time?: { completed?: number };
            error?: unknown;
            structured?: unknown;
          };
        };
        const info = messageProps.info;
        const isCurrentAssistantMessage = info?.sessionID === activeSessionId && info?.role === 'assistant';
        if (isCurrentAssistantMessage) {
          if (info?.structured !== undefined && info.structured !== null && typeof info.structured === 'object' && !Array.isArray(info.structured)) {
            capturedStructuredOutput = info.structured as Record<string, unknown>;
          }
          const streamError = extractOpenCodeErrorMessage(info?.error);
          const streamClass = classifyRateLimitError(streamError, extractStatusCode(info?.error));
          if (streamClass !== 'NotRateLimit') rateLimitClass = streamClass;
          if (streamError || streamClass !== 'NotRateLimit') {
            success = false;
            failureMessage = streamError ?? `HTTP ${RATE_LIMIT_STATUS_CODE} Too Many Requests`;
            diag.onStreamError('message.updated', sanitizeAttemptError(failureMessage));
            break;
          }
        }
        continue;
      }

      if (sseEvent.type === 'message.completed') {
        const completedProps = sseEvent.properties as {
          info?: {
            sessionID?: string;
            role?: 'assistant' | 'user';
            error?: unknown;
            structured?: unknown;
          };
        };
        const info = completedProps.info;
        const isCurrentAssistantMessage = info?.sessionID === activeSessionId && info?.role === 'assistant';
        if (isCurrentAssistantMessage) {
          if (info?.structured !== undefined && info.structured !== null && typeof info.structured === 'object' && !Array.isArray(info.structured)) {
            capturedStructuredOutput = info.structured as Record<string, unknown>;
          }
          const streamError = extractOpenCodeErrorMessage(info?.error);
          const streamClass = classifyRateLimitError(streamError, extractStatusCode(info?.error));
          if (streamClass !== 'NotRateLimit') rateLimitClass = streamClass;
          if (streamError || streamClass !== 'NotRateLimit') {
            success = false;
            failureMessage = streamError ?? `HTTP ${RATE_LIMIT_STATUS_CODE} Too Many Requests`;
            diag.onStreamError('message.completed', sanitizeAttemptError(failureMessage));
            break;
          }
        }
        continue;
      }

      if (sseEvent.type === 'message.failed') {
        const failedProps = sseEvent.properties as {
          info?: {
            sessionID?: string;
            role?: 'assistant' | 'user';
            error?: unknown;
          };
        };
        const info = failedProps.info;
        const isCurrentAssistantMessage = info?.sessionID === activeSessionId && info?.role === 'assistant';
        if (isCurrentAssistantMessage) {
          success = false;
          failureMessage = extractOpenCodeErrorMessage(info?.error) ?? 'OpenCode message failed';
          rateLimitClass = classifyRateLimitError(failureMessage, extractStatusCode(info?.error));
          diag.onStreamError('message.failed', sanitizeAttemptError(failureMessage));
          break;
        }
        continue;
      }

      if (sseEvent.type === 'session.compacted') {
        const properties = sseEvent.properties as { sessionID?: string; reason?: string };
        if (properties.sessionID === activeSessionId && properties.reason === 'auto') {
          options.onStream?.({ type: 'context_compacted', data: { sessionId: activeSessionId } });
          if (options.stopOnCompaction && compactionStop === undefined && !streamAbortController.signal.aborted) {
            compactionStop = sessionLifecycle.stopServerSessionOnce();
          }
        }
        continue;
      }

      if (sseEvent.type === 'session.interrupted') {
        if (compactionStop !== undefined && sseEvent.properties.reason === 'user') {
          idleConfirmed = true;
          sessionLifecycle.confirmIdle();
        } else {
          success = false;
          failureMessage = 'OpenCode execution interrupted';
        }
        break;
      }

      if (sseEvent.type === 'session.status') {
        const statusProps = sseEvent.properties as {
          sessionID?: string;
          status?: { type?: string };
        };
        if (statusProps.sessionID === activeSessionId && statusProps.status?.type === 'idle') {
          idleConfirmed = true;
          sessionLifecycle.confirmIdle();
          break;
        }
        continue;
      }

      if (sseEvent.type === 'session.idle') {
        const idleProps = sseEvent.properties as { sessionID: string };
        if (idleProps.sessionID === activeSessionId) {
          idleConfirmed = true;
          sessionLifecycle.confirmIdle();
          break;
        }
        continue;
      }

      if (sseEvent.type === 'session.error') {
        const errorProps = sseEvent.properties as {
          sessionID?: string;
          error?: { type?: string };
          stepFailure?: boolean;
        };
        if (errorProps.sessionID === activeSessionId) {
          // The interrupt can abort an in-flight model step before the terminal
          // execution event. Keep consuming the session stream until that event.
          if (compactionStop !== undefined && errorProps.stepFailure === true && errorProps.error?.type === 'aborted') continue;
          success = false;
          failureMessage = extractOpenCodeErrorMessage(errorProps.error) ?? 'OpenCode session error';
          resumeFailureCategory = rejectedResumeCategory(errorProps.error, options);
          rateLimitClass = classifyRateLimitError(failureMessage, extractStatusCode(errorProps.error));
          diag.onStreamError('session.error', sanitizeAttemptError(failureMessage));
          break;
        }
        continue;
      }
    }
    } catch (error) {
      streamConsumptionError = error;
    }
    let streamCloseError: unknown;
    try {
      if (streamIterator.return !== undefined) {
        await withTimeout(
          () => streamIterator.return!(undefined).then(() => undefined),
          OPENCODE_SESSION_ABORT_TIMEOUT_MS,
          'OpenCode stream iterator close timed out',
          options.abortSignal,
        );
      }
    } catch (error) {
      streamCloseError = error;
    }
    if (streamConsumptionError !== undefined && streamCloseError !== undefined) {
      throw new AggregateError(
        [streamConsumptionError, streamCloseError],
        'OpenCode stream consumption and cleanup failed',
      );
    }
    if (streamConsumptionError !== undefined) {
      throw streamConsumptionError;
    }
    if (streamCloseError !== undefined) {
      throw streamCloseError;
    }

    if (compactionStop !== undefined) {
      const stopped = await compactionStop;
      if (!stopped.ok) throw stopped.error;
      // The v2 stop RPC waits until the session is idle, even if SSE closed first.
      idleConfirmed = true;
      sessionLifecycle.confirmIdle();
    }
    throwIfServerInvalidated();

    // Guard-triggered and external aborts cancel the stream. If the
    // iterator ends without throwing, the loop falls through with
    // success still true - do not let a timed-out or aborted stream
    // pass as a completed call (a stalled stream after a rejected
    // permission would otherwise be reported as done).
    if (
      success
      && streamAbortController.signal.aborted
      && (abortCause === 'timeout' || abortCause === 'deadline' || abortCause === 'external')
    ) {
      success = false;
      failureMessage = abortCause === 'timeout'
        ? timeoutMessage
        : abortCause === 'deadline'
          ? guardSuite.getCallFailure()?.verdict.reason ?? OPENCODE_STREAM_ABORTED_MESSAGE
          : OPENCODE_STREAM_ABORTED_MESSAGE;
    }

    if (success && guardIngressState.pendingPartDeltas.size > 0) {
      success = false;
      failureMessage = 'OpenCode stream protocol failure: unresolved part type for buffered text delta';
    }

    if (success && !idleConfirmed) {
      success = false;
      failureMessage = 'OpenCode stream ended before the session became idle';
    }

    // All remaining text parts form the answer after the last tool part. A turn that ends with a
    // tool has no answer because tool handling cleared every earlier text part.
    content = [...textContentParts.values()].join('');
    if (!success && !streamAbortController.signal.aborted) {
      streamAbortController.abort();
    }
    await awaitPromptCompletion();
    throwIfCallAborted();
    throwIfServerInvalidated();
    if (promptError !== undefined) {
      if (success || abortCause === 'prompt') {
        success = false;
        failureMessage = promptError;
      } else if (!failureMessage) {
        failureMessage = promptError;
      }
    }
    pendingCompletion = {
      reason: success ? 'normal' : 'error',
      ...(success ? {} : { detail: sanitizeAttemptError(failureMessage) }),
    };

    if (!success) {
      let message = failureMessage || 'OpenCode execution failed';
      const stopResult = await sessionLifecycle.stopServerSessionOnce();
      throwIfCallAborted();
      throwIfServerInvalidated();
      if (!stopResult.ok) {
        message = stopResult.error.message;
        const sanitizedMessage = sanitizeAttemptError(message);
        scheduleResultEmission(false, sanitizedMessage, activeSessionId);
        throwIfServerInvalidated();
        return {
          persona: agentType,
          status: 'error',
          content: sanitizedMessage,
          error: sanitizedMessage,
          timestamp: new Date(),
          sessionId: activeSessionId,
          ...(attempt > 1 ? { retryCount: attempt - 1 } : {}),
        };
      }
      // The server caught the cause of death if it was stopped with a certified transfer silent timeout
      // 429 Comment
      // The message string cannot be identified by itself, so the session will be examined.
      if (
        abortCause === 'timeout'
        && rateLimitClass === 'NotRateLimit'
        && classifyRateLimitError(message) === 'NotRateLimit'
        && opencodeApiClient !== undefined
        && activeSessionId !== undefined
      ) {
        const rateLimitMessage = await postmortemRateLimitError(
          opencodeApiClient,
          activeSessionId,
          options.cwd,
          options.abortSignal,
        );
        throwIfCallAborted();
        throwIfServerInvalidated();
        if (rateLimitMessage !== undefined) {
          // We're going to have to do something about this.
          // That's why it's so important.
          log.warn('OpenCode stream stalled on a provider rate limit', {
            sessionId: activeSessionId,
            model: options.model,
          });
          message = rateLimitMessage.message;
          rateLimitClass = rateLimitMessage.classification;
        }
      }
      if (rateLimitClass === 'NotRateLimit') rateLimitClass = classifyRateLimitError(message);
      if (rateLimitClass !== 'NotRateLimit') {
        return await handleRateLimitFailure(message, rateLimitClass, activeSessionId);
      }
      if (!options.callerManagedSession && compactionStop === undefined && toolGuardFailure !== undefined) {
        const toolGuardRecoveryAction = resolveToolGuardRecoveryAction(
          callState.toolGuardRecovery,
          getToolGuardFailureFingerprint(toolGuardFailure),
        );
        if (toolGuardRecoveryAction === 'correction') {
          throwIfCallAborted();
          callState.toolGuardRecovery = markToolGuardCorrectionPending(
            callState.toolGuardRecovery,
            activeSessionId,
            getToolGuardFailureFingerprint(toolGuardFailure),
            buildToolGuardCorrectionPrompt(toolGuardFailure, unavailableLoopServerTools),
          );
          guardSuite.noteRecovery();
          callState.maxAttempts = Math.max(callState.maxAttempts, attempt + 1);
          log.debug('OpenCode tool loop detected; sending one in-session correction', {
            agentType,
            previousAttempt: attempt,
            sessionId: activeSessionId,
            kind: toolGuardFailure.kind,
            fingerprint: getToolGuardFailureFingerprint(toolGuardFailure).slice(0, 12),
            toolHealth: guardSuite.stats(),
          });
          await this.waitForRetryDelay(attempt, options.abortSignal);
          throwIfCallAborted();
          throwIfServerInvalidated();
          return RETRY_ATTEMPT;
        }

        if (toolGuardRecoveryAction === 'fresh_session') {
          throwIfCallAborted();
          callState.toolGuardRecovery = markToolGuardFreshSessionUsed(callState.toolGuardRecovery, toolGuardFailure.kind);
          guardSuite.noteRecovery();
          callState.maxAttempts = Math.max(callState.maxAttempts, attempt + 1);
          log.debug('OpenCode tool guard failure; retrying prompt once in a fresh session with a continuation preamble', {
            agentType,
            previousAttempt: attempt,
            previousSessionId: activeSessionId,
            reason: toolGuardFailure.kind,
            toolHealth: guardSuite.stats(),
          });
          await this.waitForRetryDelay(attempt, options.abortSignal);
          throwIfCallAborted();
          throwIfServerInvalidated();
          return RETRY_ATTEMPT;
        }
      }

      // So, we're going to go back to the beginning of this video.
      // It's a loop failure, not a transfer.
      // So let's take a look at what's going on.
      // It doesn’t confuse me.
      const retriable = toolGuardFailure === undefined
        && this.isRetriableError(message, abortCause);
      if (!options.callerManagedSession && compactionStop === undefined && retriable && attempt < OPENCODE_RETRY_MAX_ATTEMPTS) {
        throwIfCallAborted();
        log.info('Retrying OpenCode call after transient failure', {
          agentType,
          attempt,
          message: sanitizeAttemptError(message),
        });
        await this.waitForRetryDelay(attempt, options.abortSignal);
        throwIfCallAborted();
        throwIfServerInvalidated();
        return RETRY_ATTEMPT;
      }

      if (callState.toolGuardRecovery.freshSessionUsed) {
        log.debug('OpenCode recovery attempt finished', {
          agentType,
          attempt,
          sessionId: activeSessionId,
          toolGuardFreshSessionUsed: callState.toolGuardRecovery.freshSessionUsed,
          outcome: 'error',
          message: sanitizeAttemptError(message),
        });
      }

      // Observation: Leave tool Health as a formula for the value correction.
      // (debug log + agentresponse.debugInfo).
      const failureToolHealth = guardSuite.stats();
      log.debug('OpenCode tool health at failure', { agentType, ...failureToolHealth });
      throwIfCallAborted();
      throwIfServerInvalidated();
      const sanitizedMessage = sanitizeAttemptError(message);
      scheduleResultEmission(false, sanitizedMessage, activeSessionId);
      throwIfServerInvalidated();
      return {
        persona: agentType,
        status: 'error',
        content: sanitizedMessage,
        error: sanitizedMessage,
        timestamp: new Date(),
        sessionId: activeSessionId,
        debugInfo: { toolHealth: failureToolHealth },
        ...(resumeFailureCategory === undefined ? {} : { failureCategory: resumeFailureCategory }),
        ...(attempt > 1 ? { retryCount: attempt - 1 } : {}),
      };
    }

    if (callState.toolGuardRecovery.freshSessionUsed) {
      log.debug('OpenCode recovery attempt finished', {
        agentType,
        attempt,
        sessionId: activeSessionId,
        toolGuardFreshSessionUsed: callState.toolGuardRecovery.freshSessionUsed,
        outcome: 'success',
      });
    }

    // The analysis error for JSON in the bug log below will include part of the response, and the secret values found in the response will also be added here to the subject.
    state.sensitiveSources.collect(state.responseBuffer.sensitiveValues);
    const trimmed = content.trim();

    // If the format is not captured at the event,
    // (The whole response JSON object, or the conventional fensed JSON, will be checked downstream.)
    if (capturedStructuredOutput === undefined && options.outputSchema !== undefined) {
      try {
        capturedStructuredOutput = parseStructuredOutputObject(trimmed);
      } catch (fallbackError) {
        // The fallback failure is clenched, but the trail remains for research.
        // I'll leave it to you to test the lower flow and correct correction.
        log.debug('Structured output fallback extraction failed', {
          agentType,
          error: sanitizeAttemptError(getErrorMessage(fallbackError)),
        });
      }
    }

    // So, I'm going to do a little bit of an analysis of the income tax.
    // (To sample the distribution of the "paying" line as a school's official data.)
    const successToolHealth = guardSuite.stats();
    if (successToolHealth.totalErrors > 0) {
      log.debug('OpenCode tool health at success', { agentType, ...successToolHealth });
    }
    throwIfCallAborted();
    throwIfServerInvalidated();
    scheduleResultEmission(true, trimmed, activeSessionId);
    throwIfServerInvalidated();
    return {
      persona: agentType,
      status: 'done',
      content: trimmed,
      timestamp: new Date(),
      sessionId: activeSessionId,
      ...(capturedStructuredOutput !== undefined ? { structuredOutput: capturedStructuredOutput } : {}),
      debugInfo: { toolHealth: successToolHealth },
      ...(attempt > 1 ? { retryCount: attempt - 1 } : {}),
    };
  } catch (error) {
    const invalidationError = currentServerInvalidationError()
      ?? (error instanceof OpenCodeSharedServerInvalidationError ? error : undefined);
    if (invalidationError !== undefined) {
      serverInvalidationError ??= invalidationError;
      return buildServerInvalidationResponse(invalidationError);
    }

    const message = getErrorMessage(error);
    let errorMessage = streamAbortController.signal.aborted
      ? abortCause === 'timeout'
        ? timeoutMessage
        : abortCause === 'deadline'
          ? guardSuite.getCallFailure()?.verdict.reason ?? OPENCODE_STREAM_ABORTED_MESSAGE
        : abortCause === 'prompt' && promptError !== undefined
          ? promptError
          : OPENCODE_STREAM_ABORTED_MESSAGE
      : message;

    const stopResult = await sessionLifecycle?.stopServerSessionOnce();
    const invalidationAfterStop = currentServerInvalidationError();
    if (stopResult !== undefined && !stopResult.ok) {
      attemptCleanupError = combineAttemptAndCleanupErrors(error, stopResult.error);
      errorMessage = attemptCleanupError.message;
    } else if (invalidationAfterStop !== undefined) {
      attemptCleanupError = combineAttemptAndCleanupErrors(error, invalidationAfterStop);
      errorMessage = attemptCleanupError.message;
    }
    if (invalidationAfterStop !== undefined) {
      return buildAttemptErrorResponse(errorMessage);
    }

    const exceptionClass = rateLimitClass !== 'NotRateLimit'
      ? rateLimitClass : classifyRateLimitError(errorMessage, extractStatusCode(error));
    if (!options.abortSignal.aborted && (stopResult === undefined || stopResult.ok)
      && exceptionClass !== 'NotRateLimit') {
      try {
        return await handleRateLimitFailure(errorMessage, exceptionClass, sessionId);
      } catch (retryError) {
        const invalidation = currentServerInvalidationError();
        if (invalidation !== undefined) return buildServerInvalidationResponse(invalidation);
        errorMessage = getErrorMessage(retryError);
      }
    }

    pendingCompletion = {
      reason: abortCause === 'timeout'
        ? 'timeout'
        : streamAbortController.signal.aborted && abortCause !== 'prompt'
          ? 'abort'
          : 'error',
      detail: sanitizeAttemptError(errorMessage),
    };

    const retriable = (stopResult === undefined || stopResult.ok)
      && this.isRetriableError(errorMessage, abortCause);
    if (!options.callerManagedSession && compactionStop === undefined && retriable && attempt < OPENCODE_RETRY_MAX_ATTEMPTS) {
      throwIfCallAborted();
      log.info('Retrying OpenCode call after transient exception', {
        agentType,
        attempt,
        errorMessage: sanitizeAttemptError(errorMessage),
        error: sanitizeAttemptError(message),
      });
      await this.waitForRetryDelay(attempt, options.abortSignal);
      throwIfCallAborted();
      const invalidationAfterRetryDelay = currentServerInvalidationError();
      if (invalidationAfterRetryDelay !== undefined) {
        return buildServerInvalidationResponse(invalidationAfterRetryDelay);
      }
      return RETRY_ATTEMPT;
    }

    if (sessionId) {
      scheduleResultEmission(false, sanitizeAttemptError(errorMessage), sessionId);
    }
    const invalidationBeforeErrorReturn = currentServerInvalidationError();
    if (invalidationBeforeErrorReturn !== undefined) {
      return buildServerInvalidationResponse(invalidationBeforeErrorReturn);
    }

    const sanitizedErrorMessage = sanitizeAttemptError(errorMessage);
    const failureCategory = resolveOpenCodeAbortFailureCategory(abortCause)
      ?? resumeFailureCategory ?? rejectedResumeCategory(error, options);
    return {
      persona: agentType,
      status: 'error',
      content: sanitizedErrorMessage,
      error: sanitizedErrorMessage,
      timestamp: new Date(),
      sessionId,
      ...(failureCategory === undefined ? {} : { failureCategory }),
      ...(attempt > 1 ? { retryCount: attempt - 1 } : {}),
    };
  } finally {
    guardSuite.stopAttempt();
    if (options.abortSignal) {
      options.abortSignal.removeEventListener('abort', onExternalAbort);
    }
    if (!streamAbortController.signal.aborted) {
      streamAbortController.abort();
    }
    await awaitPromptCompletion();
    const stopResult = serverInvalidationError === undefined
      ? await sessionLifecycle?.stopServerSessionOnce()
      : undefined;
    if (stopResult !== undefined && !stopResult.ok) {
      log.warn('OpenCode server session could not be stopped; shared server invalidated', {
        sessionId,
        error: sanitizeAttemptError(stopResult.error.message),
      });
    }
    const invalidationAfterCleanup = currentServerInvalidationError();
    finalizationInvalidationError = invalidationAfterCleanup;
  }
    })();

    // Before handing over the drop, determine the last invalidation and observable results.
    const callAbortError = options.abortSignal?.aborted
      ? new Error(guardSuite.getCallFailure()?.verdict.reason ?? OPENCODE_STREAM_ABORTED_MESSAGE)
      : undefined;
    const finalizationError = callAbortError
      ?? attemptCleanupError
      ?? currentServerInvalidationError()
      ?? finalizationInvalidationError;
    if (finalizationError !== undefined) {
      attemptResult = buildAttemptErrorResponse(finalizationError);
      const finalizationMessage = attemptResult.error ?? attemptResult.content;
      pendingCompletion = {
        reason: 'error',
        detail: finalizationMessage,
      };
      if (attemptResult.sessionId) {
        scheduleResultEmission(
          false,
          attemptResult.error ?? attemptResult.content,
          attemptResult.sessionId,
        );
      }
    }
    if (pendingCompletion !== undefined) {
      diagRef?.onCompleted(pendingCompletion.reason, pendingCompletion.detail);
    }
    if (!options.abortSignal?.aborted) {
      flushSensitiveTextStreams(options.onStream, state);
    }
    if (!options.abortSignal?.aborted && pendingResultEmission !== undefined) {
      emitResult(
        options.onStream,
        pendingResultEmission.success,
        pendingResultEmission.content,
        pendingResultEmission.sessionId,
        state.sensitiveSources,
      );
    }
    state.sensitiveSources.collect(state.responseBuffer.sensitiveValues);
    if (attemptResult === RETRY_ATTEMPT || attemptResult.error === undefined) return attemptResult;
    return { ...attemptResult, error: sanitizeSensitiveTextWithKnownValues(attemptResult.error, state.sensitiveSources) };
  } finally {
    removeServerInvalidationListener?.();
    release?.();
    try {
      await options.preparedMcp?.dispose?.();
    } catch (error) {
      log.debug('Failed to clean up OpenCode MCP config', { error: getErrorMessage(error) });
    }
  }
  }
  async compactSession(options: OpenCodeCompactSessionOptions, executionContext: OpenCodeExecutionContext): Promise<void> {
    await compactOpenCodeSessionWithCoordinator(options, executionContext);
  }

  /** Call OpenCode with a custom agent configuration (system prompt + prompt) */
  async callCustom(
    agentName: string,
    prompt: string,
    systemPrompt: string,
    options: OpenCodeCallOptions,
    executionContext: OpenCodeExecutionContext,
  ): Promise<AgentResponse> {
    return this.call(agentName, prompt, {
      ...options,
      systemPrompt,
    }, executionContext);
  }
}
