import { z } from 'zod/v4';
import type { ManagerResultEvent } from './managerResult.js';
import type { ApprovedDirectorGoal } from './goalRegistration.js';
import type { WaitCommandCompleted } from './waitCommand.js';
import type { EpicEvent } from './epicEvent.js';
import type { ConversationActor, DirectorMessageOrigin } from '../../infra/conversations/schema.js';
import type { GoalExecutionOrigin, GoalQuestion, GoalTaskResult } from '../../infra/goals/schema.js';
import type { ConversationCommand } from '../../features/manager/conversationPort.js';
import type { AssistantCliOverrides } from '../config/provider-resolution.js';

/** F to verify the input and make D is used as a conversation operation. */
export type HumanCommand = Exclude<ConversationCommand, { kind: 'abort_turn' | 'answer_question' }>;

/** C/E So let’s go through the code C/D is used to match the same execution. */
export interface TaskRef {
  repositoryDirectory: string;
  goalId: string;
  taskName: string;
  runSlug?: string;
  executionId?: string;
}

const observationId = z.string().min(1).max(128);
export const DirectorStateObservationSchema = z.object({
  kind: z.literal('director_state_changed'), targetId: observationId, generation: observationId, observedAt: z.iso.datetime(),
  managerConversationId: observationId, repositoryDirectory: z.string(), goalId: observationId.nullable(), state: z.string(),
}).strict();

export const DirectorInquiryReminderEventSchema = z.object({
  kind: z.literal('director_inquiry_reminder'), managerId: observationId, questionId: z.uuid(),
  goal: z.object({ repositoryDirectory: z.string(), goalId: z.uuid() }).strict().optional(),
}).strict();

export type DirectorInquiryReminderEvent = z.infer<typeof DirectorInquiryReminderEventSchema>;

/** E makes it from evidence, C/D rechecks the state and handles it. */
export type WatchObservation = {
  targetId: string;
  generation: string;
  observedAt: string;
} & (
  | { kind: 'run_process_lost'; task: TaskRef; pid: number; startTime: string | null }
  | { kind: 'pr_changed'; repositoryDirectory: string; goalId: string; url: string; state: 'MERGED' | 'CLOSED' }
  | { kind: 'pr_conflicting'; repositoryDirectory: string; goalId: string; url: string }
  | { kind: 'pr_mismatch'; repositoryDirectory: string; goalId: string; url: string; reason: string }
  | { kind: 'run_launch_stalled'; repositoryDirectory: string }
  | { kind: 'watch_failed'; reason: string }
  | z.infer<typeof DirectorStateObservationSchema>
);

/** F/C/E It’s not just about how we make it. It’s about how we make it A to determine the priority,D is used in the context of the conversation. */
export type TurnEvent =
  | EpicEvent
  | WaitCommandCompleted
  | ManagerResultEvent
  // Fix connections to statements. session profile/ model does not replace the overwrite.
  | { kind: 'human_command'; command: HumanCommand; speaker: ConversationActor; agentOverrides?: AssistantCliOverrides }
  | { kind: 'inquiry_answer'; command: Extract<ConversationCommand, { kind: 'answer_question' }> }
  | { kind: 'task_completed' | 'task_failed'; task: TaskRef; result: GoalTaskResult }
  | { kind: 'director_message'; directorConversationId: string; text: string; origin?: DirectorMessageOrigin; humanInstructionAt?: string; repositoryDirectory?: string; imageAttachmentIds?: string[]; registration?: ApprovedDirectorGoal; inquiryAnswer?: { questionId: string; question?: string; answer: NonNullable<GoalQuestion['answer']> } }
  | { kind: 'goal_pr_failed'; repositoryDirectory: string; goalId: string; expectedSha: string; reason: string }
  | { kind: 'goal_registered'; repositoryDirectory: string; goalId: string }
  | { kind: 'goal_resumed'; repositoryDirectory: string; goalId: string; origin?: GoalExecutionOrigin }
  | { kind: 'inquiry_answered'; repositoryDirectory: string; goalId: string; questionId: string; answer: NonNullable<GoalQuestion['answer']> }
  | { kind: 'watch_observation'; observation: WatchObservation }
  | DirectorInquiryReminderEvent
  | { kind: 'patrol'; repositoryDirectory?: string; goalIds: string[]; workspaceId?: string; epicIds?: string[] };

export function eventGoalReference(event: TurnEvent): { repositoryDirectory: string; goalId?: string | null } | undefined {
  switch (event.kind) {
    case 'task_completed': case 'task_failed': return event.task;
    case 'goal_pr_failed': case 'goal_registered': case 'goal_resumed': case 'inquiry_answered': return event;
    case 'wait_command_completed': return { repositoryDirectory: event.repositoryDirectory };
    case 'director_message': case 'patrol': return event.repositoryDirectory === undefined ? undefined : { repositoryDirectory: event.repositoryDirectory };
    case 'watch_observation': {
      const observation = event.observation;
      switch (observation.kind) {
        case 'run_process_lost': return observation.task;
        case 'watch_failed': case 'director_state_changed': return undefined;
        default: return observation;
      }
    }
    default: return undefined;
  }
}

/** F It’s not just about how we make it. It’s about how we make it A will be delivered to the current execution without a queue. */
export type ControlEvent =
  | { kind: 'interrupt'; conversationId: string; operationId: string; generation: number }
  | { kind: 'stop' };

/** F/C/E It’s not just about how we make it. It’s about how we make it A/B is used for reception and deduplication eventId is fixed even if file reloading. */
export interface EventInput {
  eventId: string;
  requestId: string;
  conversationId: string;
  source: 'tui' | 'slack' | 'run' | 'director' | 'watcher' | 'daemon';
  occurredAt: string;
  event: TurnEvent;
}

/** A First await Before harvesting B to save,C/D That’s what you do.sequence  daemon Single-tuning increase throughout. */
export interface AcceptedEvent extends EventInput {
  operationId: string;
  acceptedSequence: number;
  lane: 'human' | 'other';
}

/** A We’re going to create a new version of it F/C/E is used to confirm the reception on the business. */
export type Admission =
  | { kind: 'accepted'; eventId: string; operationId: string; acceptedSequence: number; queuedMessageCount?: number; terminalReplay?: true }
  | { kind: 'rejected'; reason: 'capacity' | 'storage' | 'stopping' | 'request_conflict' | 'verification_pending' };

/** A It’s not just about how we make it. It’s about how we make it F Shows the matching and stop completion of the interrupted object. */
export type ControlReceipt = { kind: 'interrupted' | 'ignored' | 'stopped' };
