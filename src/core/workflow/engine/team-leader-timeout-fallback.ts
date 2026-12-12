import type { MorePartsResponse } from '../../../agents/agent-usecases.js';
import type { Language, PartDefinition, PartResult } from '../../models/types.js';
import { AGENT_FAILURE_CATEGORIES } from '../../../shared/types/agent-failure.js';
import {
  isTimeoutContinuationPartId,
  TIMEOUT_CONTINUATION_ID_PREFIX,
} from '../team-leader-continuation-ids.js';

export function createTimeoutContinuationFeedback(args: {
  partResults: PartResult[];
  scheduledIds: string[];
  coveredTimedOutPartIds: ReadonlySet<string>;
  language?: Language;
}): MorePartsResponse | undefined {
  const timedOutPartIds = collectUncoveredPartTimeoutIds(args.partResults, args.coveredTimedOutPartIds);

  if (timedOutPartIds.length === 0 && canFinishTimeoutContinuationPlanning(args)) {
    return {
      done: true,
      reasoning: buildTimeoutContinuationDoneReason(args.language),
      cancelPartIds: [],
      parts: [],
    };
  }

  if (!canCreateTimeoutContinuation(args.partResults, timedOutPartIds)) {
    return undefined;
  }

  const continuationId = buildUnusedTimeoutContinuationId(args.scheduledIds);

  return {
    done: false,
    reasoning: buildTimeoutContinuationReason(args.language),
    cancelPartIds: [],
    parts: [buildTimeoutContinuationPart(timedOutPartIds, continuationId, args.language)],
  };
}

export function collectUncoveredPartTimeoutIds(
  partResults: PartResult[],
  coveredTimedOutPartIds: ReadonlySet<string>,
): string[] {
  return partResults
    .filter(isPartTimeoutResult)
    .map((result) => result.part.id)
    .filter((partId) => !isTimeoutContinuationPartId(partId))
    .filter((partId) => !coveredTimedOutPartIds.has(partId));
}

function canFinishTimeoutContinuationPlanning(args: {
  partResults: PartResult[];
  coveredTimedOutPartIds: ReadonlySet<string>;
}): boolean {
  return args.coveredTimedOutPartIds.size > 0
    && !hasFailedTimeoutContinuationResult(args.partResults)
    && args.partResults.every(isSuccessfulOrPartTimeoutResult);
}

function canCreateTimeoutContinuation(
  partResults: PartResult[],
  timedOutPartIds: string[],
): boolean {
  return timedOutPartIds.length > 0
    && !hasFailedTimeoutContinuationResult(partResults)
    && partResults.every(isSuccessfulOrPartTimeoutResult);
}

export function hasFailedTimeoutContinuationResult(partResults: PartResult[]): boolean {
  return partResults.some((result) => (
    isTimeoutContinuationPartId(result.part.id) && result.response.status === 'error'
  ));
}

function isSuccessfulOrPartTimeoutResult(result: PartResult): boolean {
  return result.response.status === 'done' || isPartTimeoutResult(result);
}

function isPartTimeoutResult(result: PartResult): boolean {
  return result.response.status === 'error'
    && result.response.failureCategory === AGENT_FAILURE_CATEGORIES.PART_TIMEOUT;
}

function buildUnusedTimeoutContinuationId(scheduledIds: string[]): string {
  const usedIds = new Set(scheduledIds);
  if (!usedIds.has(TIMEOUT_CONTINUATION_ID_PREFIX)) {
    return TIMEOUT_CONTINUATION_ID_PREFIX;
  }

  for (let suffix = 2; ; suffix += 1) {
    const candidate = `${TIMEOUT_CONTINUATION_ID_PREFIX}-${suffix}`;
    if (!usedIds.has(candidate)) {
      return candidate;
    }
  }
}

function buildTimeoutContinuationPart(
  timedOutPartIds: string[],
  continuationId: string,
  language?: Language,
): PartDefinition {
  return {
    id: continuationId,
    title: 'Timeout continuation',
    instruction: buildTimeoutContinuationInstruction(timedOutPartIds, language),
  };
}

function buildTimeoutContinuationInstruction(timedOutPartIds: string[], _language?: Language): string {
  const idList = timedOutPartIds.join(', ');

  return [
    'Continue the work from the timed-out part.',
    '',
    `Timed-out part: ${idList}`,
    '',
    '- Preserve existing changes',
    '- Inspect the timed-out part result and the current working tree',
    '- Do not redo completed work; carry over only unfinished work',
    '- Change only the minimum scope needed to complete the implementation',
    '- Run heavy full verification only as a final check when needed',
  ].join('\n');
}

function buildTimeoutContinuationReason(_language?: Language): string {
  return 'Feedback failed after part_timeout, so create a continuation part that preserves existing changes.';
}

function buildTimeoutContinuationDoneReason(_language?: Language): string {
  return 'The timeout continuation part has already run, so finish planning.';
}
