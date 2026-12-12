import type { ConversationActivity } from '../../shared/types/conversation-activity.js';
import type { ToolActivityEntry } from '../../shared/tool-activity/types.js';
import type { ConversationClientSnapshot } from '../manager/conversationIpcClient.js';
import type { ResponseActivity } from './director-api.js';

const RECENT_EVENTS = 2;

type ToolProgress = ResponseActivity['events'][number] & { sequence: number };

function toolLabels(tool: string): { action: string; completion?: string } {
  switch (tool.replace(/^mcp__takt_director__|^takt_director_(?=takt_)/u, '')) {
    case 'takt_list_goals':
    case 'takt_get_goal':
    case 'takt_list_goal_activity': return { action: 'Checking goal status' };
    case 'takt_list_manager_inquiries':
    case 'takt_list_goal_questions':
    case 'takt_get_goal_question': return { action: 'Checking inquiries' };
    case 'takt_list_managers': return { action: 'Checking assigned Managers' };
    case 'takt_tell_manager': return { action: 'Sending a request to the assigned Manager', completion: 'Received the result of the request to the assigned Manager' };
    case 'takt_list_director_history':
    case 'takt_get_director_history': return { action: 'Checking conversation history' };
    case 'takt_get_github_item': return { action: 'Checking GitHub status', completion: 'Finished checking GitHub status' };
    case 'takt_notify_human': return { action: 'Processing a notification', completion: 'Finished processing the notification' };
    case 'StructuredOutput': return { action: 'Preparing a reply' };
    default: return { action: 'Running an operation', completion: 'Finished the operation' };
  }
}

function activityLabel(activity: ConversationActivity | undefined): string | undefined {
  switch (activity?.kind) {
    case 'thinking': return 'Thinking';
    case 'responding': return 'Preparing a reply';
    case 'tool': return toolLabels(activity.tool).action;
    default: return undefined;
  }
}

function toolEvents(entry: ToolActivityEntry): ToolProgress[] {
  const { action, completion } = toolLabels(entry.tool);
  const start = entry.startSequence === undefined || entry.startedAt === undefined
    ? [] : [{ at: entry.startedAt, label: action, sequence: entry.startSequence }];
  if (entry.status === 'running' || entry.completionSequence === undefined || entry.completedAt === undefined) return start;
  return [...start, {
    at: entry.completedAt,
    label: entry.status === 'failure' ? `${action} (failed)` : completion ?? `${action} (done)`,
    sequence: entry.completionSequence,
  }];
}

export function responseActivity(snapshot: ConversationClientSnapshot & { activity?: ConversationActivity }): ResponseActivity | undefined {
  const running = snapshot.state?.running;
  if (snapshot.connection !== 'connected' || snapshot.readStatus !== 'complete' || running?.generation === undefined) return undefined;

  const recentToolHistory = snapshot.items.find((item) => item.kind === 'tool_history' && !item.history.finished
    && item.history.operationId === running.operationId && item.history.generation === running.generation);
  // The active snapshot keeps completed tools between polls, including tools that start and finish in one interval.
  const events = recentToolHistory?.kind === 'tool_history'
    ? recentToolHistory.history.history.entries.flatMap(toolEvents).sort((a, b) => a.sequence - b.sequence).slice(-RECENT_EVENTS)
      .map(({ at, label }) => ({ at, label }))
    : [];
  const label = activityLabel(snapshot.activity);
  return label === undefined && events.length === 0 ? undefined : { label, events };
}
