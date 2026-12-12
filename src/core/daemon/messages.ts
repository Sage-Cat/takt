import type { ConversationAssignment, ConversationRecord } from '../../infra/conversations/schema.js';
import type { OperationResult, SnapshotRead, SnapshotItem, QuestionTarget } from '../../features/manager/conversationPort.js';
import type { GoalQuestion } from '../../infra/goals/schema.js';
import type { ManagerDelegationRef } from './managerResult.js';
import type { AcceptedEvent } from './events.js';
import type { AssistantCliOverrides } from '../config/provider-resolution.js';
import type { ConversationProgress } from '../../shared/types/conversation-activity.js';

export interface TurnIdentity {
  conversationId: string;
  operationId: string;
  generation: number;
}

export interface ConversationSession {
  imageAttachmentIds?: string[];
  provider: string;
  model: string | null;
  sessionId: string | null;
  contextKey?: string;
  agentOverrides?: AssistantCliOverrides;
}

/** The conditional-save version advances independently of the proposal revision. */
export interface ConversationTurnState {
  version: number;
  assignment: ConversationAssignment;
  session: ConversationSession;
  revision: number;
  proposals: ConversationRecord['proposals'];
  approvals: ConversationRecord['approvals'];
  registrationRecovery?: ConversationRecord['registrationRecovery'];
  interruptedMessage?: string | null;
  interruptedImageAttachmentIds?: string[];
}

/** A repeated operation ID returns the stored result before checking the version. */
export interface ConversationChange {
  operationId: string;
  expectedVersion: number;
  session?: ConversationSession;
  proposal?: { revision: number; proposals: ConversationRecord['proposals'] };
  approvals?: ConversationRecord['approvals'];
  registrationRecovery?: ConversationRecord['registrationRecovery'] | null;
  interruptedMessage?: string | null;
  interruptedImageAttachmentIds?: string[];
}

export interface TurnStart {
  // C passes the per-message overrides on event.event into preparation and settings resolution.
  event: AcceptedEvent;
  turn: TurnIdentity;
  state: ConversationTurnState;
  managerResultCandidates?: ManagerDelegationRef[];
}

export type TurnOutcome =
  | { kind: 'deferred'; change?: never }
  | { kind: 'completed'; result: OperationResult; change?: ConversationChange;
      proposalEvent?: { proposals: ConversationRecord['proposals']; message: string } }
  | { kind: 'failed'; message: string; change?: ConversationChange }
  // Apply session updates and release approval reservations finalized by this turn's interrupt, even after it stops.
  // Ignore completed or failed changes from the interrupted turn and notifications from other turns or generations.
  | { kind: 'interrupted'; message?: string; change?: ConversationChange };

/** Persist the result, apply it, and mark it settled in that order. Replay only this value on recovery. */
export interface TurnResult extends TurnIdentity {
  event: AcceptedEvent;
  outcome: TurnOutcome;
}

export type RuntimeMessage =
  | { kind: 'turn_progress'; turn: TurnIdentity; message: ConversationProgress }
  | { kind: 'turn_finished'; turn: TurnIdentity; outcome: TurnOutcome };

export interface InquiryNotice {
  conversationId: string;
  target: QuestionTarget;
  question: GoalQuestion;
}

/** Build items lazily. The turn-start read gets turnState and then cancels the read. */
export interface ConversationSnapshot extends SnapshotRead {
  items: AsyncIterable<SnapshotItem & { recordedAt?: string }>;
  queuedMessageCount?: number;
  generation: number | null;
  turnState: ConversationTurnState;
}

export function usesProposalResultForTranscript(outcome: TurnOutcome): boolean {
  return outcome.kind === 'completed' && outcome.proposalEvent !== undefined
    && (outcome.result.kind === 'goal_handed_off' || outcome.result.kind === 'notice'
      || (outcome.result.kind === 'reply' && outcome.proposalEvent.proposals.length === 0))
    && outcome.result.message === outcome.proposalEvent.message;
}
