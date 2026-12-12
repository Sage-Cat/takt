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

/** version is a conditional preservation version. of the proposal revision I think that I will be independent. */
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

/** Same as operationId Re-reflecting can be done by verifying the version. */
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
  // C  event.event per word agentOverrides Pass to the touch panel and setting solution.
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
  // In addition to the session update and decommission reservation established by the current turn-off, it will still be reflected after the break.
  // The change of complete/ failed return turn and the other generation's notifications will not reflect.
  | { kind: 'interrupted'; message?: string; change?: ConversationChange };

/** saveResult → apply → markSettled.Only this value is reflected when restoring. */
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

/** items generates delays. Read the turn start turnState Get cancel . */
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
