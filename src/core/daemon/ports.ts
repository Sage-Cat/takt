import type { ManagerResultEvent } from './managerResult.js';
import type { AcceptedEvent, Admission, ControlEvent, ControlReceipt, EventInput, TurnEvent } from './events.js';
import type { DaemonStateRequest, DaemonStateReply } from './processProtocol.js';
import type { ConversationSnapshot, RuntimeMessage, TurnIdentity, TurnOutcome, TurnResult, TurnStart } from './messages.js';
import type { ConversationProgress } from '../../shared/types/conversation-activity.js';

/** A′ provides this port for admission and control by D/C/E. Adapters validate their inputs. */
export interface DaemonIngress {
  accept(input: EventInput): Promise<Admission>;
  control(event: ControlEvent): Promise<ControlReceipt>;
  /** Include tool history, messages, and turn results only in reads for display with toolHistory enabled. */
  snapshot(conversationId: string, request?: { toolHistory: boolean; capture?: (snapshot: ConversationSnapshot) => void }): Promise<ConversationSnapshot>;
}

/** A persists events through B and recovers unfinished entries. Recovery interrupts running human turns and redelivers other events. */
export type StoredEvent =
  | { state: 'queued'; event: AcceptedEvent }
  | { state: 'running'; event: AcceptedEvent; turn: TurnIdentity }
  | { state: 'settling'; event: AcceptedEvent; result: TurnResult };

/** B implements this for A. Updates are atomic and idempotent. Deduplication uses the event ID, conversation and request IDs, or Web operation ID. */
export interface EventStore {
  // Persist the whole event, including per-message agent overrides, for recovery and duplicate requests.
  // On failure, discard partially saved events so recovery never executes them.
  accept(event: AcceptedEvent): Promise<
    { kind: 'stored' } | { kind: 'duplicate'; event: AcceptedEvent; state: 'queued' | 'running' | 'settling' | 'settled' }
  >;
  markStarted(eventId: string, turn: TurnIdentity): Promise<void>;
  // Persist the result before applying it so restart can replay it without calling the provider again.
  saveResult(eventId: string, result: TurnResult): Promise<void>;
  // A deferred result ends the turn and returns the original event to the queue.
  markSettled(eventId: string, result: TurnResult): Promise<void>;
  restore(): Promise<{ lastAcceptedSequence: number; pending: AsyncIterable<StoredEvent> }>;
}

/** The dispatcher uses A's queue. add reserves order before storage, confirm marks persistence, and pending includes running entries but excludes deferred ones. */
export interface TurnQueues {
  add(event: AcceptedEvent): void;
  confirm(eventId: string): void;
  peekNext(canStart: (conversationId: string) => boolean): AcceptedEvent | undefined;
  markStarted(eventId: string): void;
  defer(eventId: string): void;
  resumeGoal(target: { repositoryDirectory: string; goalId: string } | { conversationId: string; goalId: string }): void;
  remove(eventId: string): void;
  pending(conversationId: string): readonly AcceptedEvent[];
}

export interface ConversationTurns {
  // Publish outcomes only for settled turns. apply delivers tentative results in order.
  readTurns(conversationId: string): Promise<readonly { operationId: string; message?: string; acceptedSequence: number; pending: boolean;
    outcome?: TurnOutcome; directorGoalDeletion?: true; suppressProposalNotice?: true }[]>;
}

/** Owns daemon persistence. apply is idempotent by turn and change.operationId. */
export interface ConversationOwner {
  begin(turn: TurnIdentity, event: TurnEvent): Promise<void>;
  inquiry(notice: import('./messages.js').InquiryNotice): Promise<void>;
  apply(result: TurnResult): Promise<void>;
  deliverSettledResult?(result: TurnResult): Promise<void>;
  progress(turn: TurnIdentity, message: ConversationProgress, signal: AbortSignal): Promise<void>;
  snapshot(conversationId: string, request: { toolHistory: boolean; capture?: (snapshot: ConversationSnapshot) => void }): Promise<ConversationSnapshot>;
}

/** C implements this port. A′ sends start and interrupt requests. start returns immediately, and exit is always reported through bus.post(turn_finished). */
export interface TurnRunner {
  start(input: TurnStart, signal: AbortSignal): void;
  resultCommitted(turn: TurnIdentity): void;
  interrupt(turn: TurnIdentity): void;
  // Wait for IPC notifications, owned child processes to exit, and all turns to report completion.
  close(): Promise<void>;
}

/** B/D implement this. They validate the target, generation, expected version, and operation ID. Business decisions stay with the caller.
 * Recheck the signal before committing storage. On cancellation, wait for side effects and cleanup before settling the promise.
 * A write committed before cancellation may report success. The dispatcher applies results after all requests settle.
 */
export interface DaemonStateOwner {
  handle(turn: TurnIdentity, request: DaemonStateRequest, signal: AbortSignal,
    context?: ManagerResultEvent | { kind: 'human_instruction'; occurredAt: string } | { kind: 'human_approval'; proposalId: string; revision: number; createIssue?: true }): Promise<DaemonStateReply>;
}

/** Accept only progress, completion, and operations on the limited state owned by the daemon. */
export interface DaemonBus {
  post(message: RuntimeMessage): Promise<void>;
  request(turn: TurnIdentity, request: DaemonStateRequest, signal: AbortSignal): Promise<DaemonStateReply>;
}

/** Verify that watchers and communication have stopped. Only the TurnRunner owns turn subprocesses. */
export interface DaemonResources {
  close(): Promise<void>;
}

/** A reports storage failures. The daemon setup logs them and calls retryStorage after recovery. */
export interface DispatchFailure {
  phase: 'accept' | 'start' | 'settle' | 'progress';
  event: AcceptedEvent;
  error: unknown;
}
