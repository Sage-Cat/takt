import type { ManagerResultEvent } from './managerResult.js';
import type { AcceptedEvent, Admission, ControlEvent, ControlReceipt, EventInput, TurnEvent } from './events.js';
import type { DaemonStateRequest, DaemonStateReply } from './processProtocol.js';
import type { ConversationSnapshot, RuntimeMessage, TurnIdentity, TurnOutcome, TurnResult, TurnStart } from './messages.js';
import type { ConversationProgress } from '../../shared/types/conversation-activity.js';

/** Ata provides and is used by D/C/E for receiving and controlling. */
export interface DaemonIngress {
  accept(input: EventInput): Promise<Admission>;
  control(event: ControlEvent): Promise<ControlReceipt>;
  /** The result of the tool history, speech, and turn is sent to the screen (read)toolHistory: true)Include only. */
  snapshot(conversationId: string, request?: { toolHistory: boolean; capture?: (snapshot: ConversationSnapshot) => void }): Promise<ConversationSnapshot>;
}

/** A  B Save and restart A restores only for unfinished.running and interrupt human input other Resupplying the issue. */
export type StoredEvent =
  | { state: 'queued'; event: AcceptedEvent }
  | { state: 'running'; event: AcceptedEvent; turn: TurnIdentity }
  | { state: 'settling'; event: AcceptedEvent; result: TurnResult };

/** B is implemented A use. Each update atomic- Both. - The duplicate key eventId,conversationId/requestId,or Web Action ID. */
export interface EventStore {
  // Per word agentOverrides Save the entire event, including restore/duplicate But keep.
  // In case of failure, even saved events will not be destroyed or restored.
  accept(event: AcceptedEvent): Promise<
    { kind: 'stored' } | { kind: 'duplicate'; event: AcceptedEvent; state: 'queued' | 'running' | 'settling' | 'settled' }
  >;
  markStarted(eventId: string, turn: TurnIdentity): Promise<void>;
  // The result will be negative before the application, and will not be called back when it is restarted.
  saveResult(eventId: string, result: TurnResult): Promise<void>;
  // Deferred ends only the turn and returns the original event to the skipped.
  markSettled(eventId: string, result: TurnResult): Promise<void>;
  restore(): Promise<{ lastAcceptedSequence: number; pending: AsyncIterable<StoredEvent> }>;
}

/** A I’m going to use the queue implementation dispatcher I’m using it.add pre-save order,confirm is complete.pending is not pending (including running). */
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
  // Outcome only applies to fixed turns. Predetermined results are delivered by application, so the review cannot be put forward.
  readTurns(conversationId: string): Promise<readonly { operationId: string; message?: string; acceptedSequence: number; pending: boolean;
    outcome?: TurnOutcome; directorGoalDeletion?: true; suppressProposalNotice?: true }[]>;
}

/** daemon the owner.apply  turn  change.operationId idemic */
export interface ConversationOwner {
  begin(turn: TurnIdentity, event: TurnEvent): Promise<void>;
  inquiry(notice: import('./messages.js').InquiryNotice): Promise<void>;
  apply(result: TurnResult): Promise<void>;
  deliverSettledResult?(result: TurnResult): Promise<void>;
  progress(turn: TurnIdentity, message: ConversationProgress, signal: AbortSignal): Promise<void>;
  snapshot(conversationId: string, request: { toolHistory: boolean; capture?: (snapshot: ConversationSnapshot) => void }): Promise<ConversationSnapshot>;
}

/** C is implemented A′ to start and stop.start Don’t wait, and don’t wait bus.post(turn_finished) to notify. */
export interface TurnRunner {
  start(input: TurnStart, signal: AbortSignal): void;
  resultCommitted(turn: TurnIdentity): void;
  interrupt(turn: TurnIdentity): void;
  // Not only do IPC notifications wait for the end of the real process and the end of the whole turn.
  close(): Promise<void>;
}

/** B/ D is implemented. The object, generation, expectation, operation IDs are verified and no business judgments are made.
 * Re-check the signall before saving, and remove it after the side effects and post-existing are over and complete the promise.
 * The saving established prior to the elimination can return success. The dipper reflects the results after all requests are completed.
 */
export interface DaemonStateOwner {
  handle(turn: TurnIdentity, request: DaemonStateRequest, signal: AbortSignal,
    context?: ManagerResultEvent | { kind: 'human_instruction'; occurredAt: string } | { kind: 'human_approval'; proposalId: string; revision: number; createIssue?: true }): Promise<DaemonStateReply>;
}

/** We’ve got progress, we’ve got finish daemon Only the operation of the limited state owned. */
export interface DaemonBus {
  post(message: RuntimeMessage): Promise<void>;
  request(turn: TurnIdentity, request: DaemonStateRequest, signal: AbortSignal): Promise<DaemonStateReply>;
}

/** Check the end of the monitoring and communication. Turnover TurnRunner Only owned. */
export interface DaemonResources {
  close(): Promise<void>;
}

/** A We’re going to have to do this in the next couple of videos retryStorage Used for calling. */
export interface DispatchFailure {
  phase: 'accept' | 'start' | 'settle' | 'progress';
  event: AcceptedEvent;
  error: unknown;
}
