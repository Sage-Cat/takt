import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import type { PartResult } from '../../models/types.js';
import type { RunPaths } from '../run/run-paths.js';
import { REPORT_INTERNAL_NAMESPACE } from '../../models/reserved-report-names.js';
import { ensurePrivateDirectory, writePrivateFile } from '../../../shared/utils/private-file.js';
import { resolvePartErrorDetail } from './team-leader-common.js';
import { safeSegment } from './team-leader-artifacts.js';

/**
 * The maximum number of characters in the summary of the part running result.
 * It's called the "Integrity" and it's called "Integrity," and it's called "Integrity."
 * Imposing reality based on over-extended measurements of 262,144 models to a report file.
 * I'll get rid of all the sentences and give the leader only about 2,000 characters.
 */
export const TEAM_LEADER_FEEDBACK_SUMMARY_MAX_CHARS = 2000;

export interface TeamLeaderPartReportPath {
  /** absolute path on the file system */
  readonly absolutePath: string;
}

export function buildTeamLeaderPartReportPath(input: {
  runPaths: RunPaths;
  stepName: string;
  partId: string;
}): TeamLeaderPartReportPath {
  const stepSegment = safeSegment(input.stepName);
  const partSegment = safeSegment(input.partId);
  const partHash = createHash('sha256').update(input.partId).digest('hex').slice(0, 8);
  const fileName = `part-${partSegment}-${partHash}.md`;
  const relativeDirectory = join(REPORT_INTERNAL_NAMESPACE, 'team-leader', stepSegment);
  const absolutePath = join(input.runPaths.reportsAbs, relativeDirectory, fileName);
  return { absolutePath };
}

export function writeTeamLeaderPartResultReport(input: {
  runPaths: RunPaths;
  stepName: string;
  result: PartResult;
}): TeamLeaderPartReportPath {
  const reportPath = buildTeamLeaderPartReportPath({
    runPaths: input.runPaths,
    stepName: input.stepName,
    partId: input.result.part.id,
  });
  ensurePrivateDirectory(dirname(reportPath.absolutePath));
  const content = buildTeamLeaderPartResultReportContent(input.result);
  writePrivateFile(reportPath.absolutePath, content);
  return reportPath;
}

function buildTeamLeaderPartResultReportContent(result: PartResult): string {
  const header = [
    `# part ${result.part.id}: ${result.part.title}`,
    '',
    `- status: ${result.response.status}`,
    ...(result.providerInfo !== undefined
      ? [`- provider: ${result.providerInfo.provider ?? 'unknown'}`, `- model: ${result.providerInfo.model ?? 'unknown'}`]
      : []),
    ...(result.durationMs !== undefined ? [`- durationMs: ${result.durationMs}`] : []),
    '',
  ].join('\n');
  if (result.response.status === 'error') {
    return `${header}## error\n\n${resolvePartErrorDetail(result)}\n`;
  }
  return `${header}## content\n\n${result.response.content}\n`;
}

/**
 * The part running results will become globalized for feedback.
 * TEAM_LEADER_FEEDBACK_SUMMARY_MAX_CHARS
 * If there's a follow-up, put a line on the end that shows the fraction.
 */
export function summarizePartResultForFeedback(fullContent: string): string {
  const maxChars = TEAM_LEADER_FEEDBACK_SUMMARY_MAX_CHARS;
  if (fullContent.length <= maxChars) {
    return fullContent;
  }
  const notice = (omittedChars: number): string =>
    `\n\n[truncated: ${omittedChars} chars; see report file for full content]`;
  const bodyBudget = maxChars - notice(fullContent.length).length;
  const truncated = fullContent.slice(0, bodyBudget);
  return `${truncated}${notice(fullContent.length - truncated.length)}`;
}
