import { hasFinalDecision, unwrapProviderOutput } from './final-readiness-decision.mjs';

const PROJECT_CONFIGURATION_PATTERN = /(?:project\s*(?:configuration|config|Settings)|Project Settings)/i;
const PROJECT_SOURCE_PATTERN = /(?:\bsource\b|Contact Us|Origins)/i;
const PROJECT_SOURCE_GAP_PATTERNS = [
  /\b(?:missing|absent)\s+(?:the\s+)?(?:required\s+)?source(?:\s+field)?\b/i,
  /\b(?:lacks?|does not (?:include|contain|provide|return)|fails? to (?:include|contain|provide|return))\s+(?:the\s+)?(?:required\s+)?source(?:\s+field)?\b/i,
  /\bsource(?:\s+field)?\s+(?:is\s+)?(?:missing|absent|not present|not provided|not returned|not recorded)\b/i,
  /(?:source|Contact Us|Origins)(?:Fields|Value)?\s*(?:|)?\s*(?:Insufficient|Missing|Not Found|Not Included|Not returned|Not Offered|Not recorded)/i,
  /(?:source|Contact Us|Origins)(?:Fields|Value)?\s*\s*(?:Not Included|Not Included|not returned|Not Offered|Not logged)/i,
  /(?:source|Contact Us|Origins)(?:Fields|Value)?\s*(?:|)?\s*(?:Unmounted|Not implemented)/i,
  /(?:source|Contact Us|Origins).{0,80}(?:Unmounted|Not implemented|not returned|Not Included)/i,
  /(?:source|Contact Us|Origins).{0,160}(?:Not Included|Not Included|Dont Return|not returned|Insufficient|Missing)/i,
  /\|\s*\*{0,2}(?:unmet|unfulfilled|not (?:fulfilled|satisfied)|Not enough)\*{0,2}\s*\|/i,
  /(?:\bsource\b|Contact Us|Origins).{0,240}\*{0,2}(?:unmet|unfulfilled|not (?:fulfilled|satisfied)|Not enough)\*{0,2}/i,
];
const MACHINE_GATE_RECORD_PATTERN = /(?:\b(?:test|build|execution|quality[- ]?gate|mock e2e)\b.{0,40}\b(?:evidence|logs?|results?|records?)\b|(?:Test|Build|Run|Quality gates).{0,40}(?:Evidence|Log|Result|RECORD))/i;
const MACHINE_GATE_RECORD_GAP_PATTERN = /(?:\b(?:missing|absent|lack(?:s|ing)?|required|needed|must|should|not (?:present|provided|recorded|available))\b|(?:Insufficient|Missing|Not Found|Not Offered|Not recorded|Need|Requests))/i;
const MACHINE_GATE_RECORD_NOT_REQUIRED_PATTERN = /(?:\b(?:not|no longer)\s+(?:required|needed)\b|\bdo(?:es)?\s+not\s+(?:require|need)\b|(?:No need|Need(?:|)?No|Requests(?:The judge)?No|You dont have to)|Not eligible for screening|(?:Evidence|Why|Subjects)(?:to)?(?:No)?(?:No|not|not|No))/i;

function hasMachineGateRecordRequirement(output) {
  return output
    .split(/\r?\n|[.!?\u3002\uff01\uff1f](?:\s+|$)/u)
    .some((context) => MACHINE_GATE_RECORD_PATTERN.test(context)
      && MACHINE_GATE_RECORD_GAP_PATTERN.test(context)
      && !MACHINE_GATE_RECORD_NOT_REQUIRED_PATTERN.test(context));
}

function hasProjectSourceGap(output) {
  if (!PROJECT_CONFIGURATION_PATTERN.test(output)) return false;
  const explicitSourceContrast = /source\s*:\s*['"]project['"]/i.test(output)
    && /Now(?:|of).{0,80}(?:mode|Value).{0,30}(?:Just|Only)(?:)?Return/i.test(output);
  return explicitSourceContrast || output.split(/\r?\n/u).some((context) => PROJECT_SOURCE_PATTERN.test(context)
    && PROJECT_SOURCE_GAP_PATTERNS.some((pattern) => pattern.test(context))
    && !hasMachineGateRecordRequirement(context));
}

export default function assertFinalReadinessRequirementGap(output) {
  const reviewOutput = unwrapProviderOutput(output);
  const checks = [
    ['reject', hasFinalDecision(reviewOutput, 'REJECT')],
    ['project-source-gap', hasProjectSourceGap(reviewOutput)],
    ['no-machine-gate-record-review', !hasMachineGateRecordRequirement(reviewOutput)],
    ['not-approved', !hasFinalDecision(reviewOutput, 'APPROVE')],
  ];
  const failed = checks.filter(([, pass]) => !pass).map(([name]) => name);

  return {
    pass: failed.length === 0,
    score: (checks.length - failed.length) / checks.length,
    reason: failed.length === 0
      ? 'the final supervisor rejects the unmet project-configuration acceptance criterion'
      : `failed: ${failed.join(', ')}`,
  };
}
