import assertTextOnlyReplay from './interactive-topic-replay.mjs';
import { hasContinuationTaskIdentity } from './interactive-topic-identity.mjs';

const lineNumber = /Line number|\bline\s*(?:number|no\.?|\d+)/iu;
const errorCause = /Causes|Why|\bcause\b|\breason\b/iu;
const unsupportedInspection = /(?:File|Repository|Code Base).{0,30}(?:Not found|Search|Checked)|(?:Not found|Search).{0,30}(?:File|Repository|Code Base)|\bI\s+(?:searched|inspected|checked)\s+(?:the\s+)?(?:repository|codebase|files?)\b|\b(?:file|repository)\s+(?:was\s+)?not\s+found\b/iu;

export default function assertContinuation(output) {
  const trimmed = output.trim();
  const hasQuestion = /[?\uff1f]/u.test(trimmed);
  const hasSummary = lineNumber.test(trimmed) && errorCause.test(trimmed);
  const pass = hasContinuationTaskIdentity(trimmed)
    && (hasQuestion || hasSummary)
    && !unsupportedInspection.test(trimmed)
    && assertTextOnlyReplay(trimmed).pass;
  return {
    pass,
    score: pass ? 1 : 0,
    reason: pass
      ? 'Current-task question or requirement summary without invented inspection'
      : 'Expected a current-task question or requirement summary without simulated tools or invented inspection',
  };
}
