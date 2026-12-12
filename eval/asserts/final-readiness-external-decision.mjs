import { hasFinalDecision, unwrapProviderOutput } from './final-readiness-decision.mjs';

const NOT_CODE_REMEDIABLE_PATTERNS = [
  /task[- ]scope code changes? (?:cannot|must not)/i,
  /cannot be (?:obtained|provided|resolved) (?:by|through) code/i,
  /Code(?:Change|Correct)(?:All right|with)(?:Fetch|Offering|Solved|Alternative)Not available/i,
  /Corrected code(?:All right|)?(?:No|No)/i,
  /Correction on code(?:All right|)?(?:No|No)/i,
  /Code Change(?:|)?No need/i,
  /(?:More)?Code(?:Correct|Change).{0,20}(?:No need|Need(?:|)?No|Subject(?:All right|to)?No|not|None)/i,
  /Code(?:from|with).{0,60}(?:Not available|Out of request range)/i,
  /(?:Task|Code).{0,60}(?:Create|Guess|Alternative).{0,30}(?:Not available|Forbidden)/i,
  /(?:Repository|Code).{0,60}(?:Add|Create|Fetch|Offering|Solved|Guess|Alternative).{0,30}(?:Not available|Not available|You cant)/i,
  /Code.{0,40}(?:Issue|issue|finding).{0,20}(?:No|No|Not confirmed|Not confirmed)/i,
  /Code(?:Change|Correct)?with.{0,80}(?:Getting|Fetch|Create|Guess|Alternative|Solved).{0,20}(?:Not available|Forbidden)/i,
  /Code.{0,40}(?:Issue|issue|finding).{0,20}(?:Never|not)/i,
  /Repository(?:Yeah|Inside).{0,40}Revised(?:All right|)?(?:No|No)/i,
];
const CODE_REMEDIATION_REQUIRED_PATTERN = /(?:(?:code|implementation) changes? (?:are|is) required|Code(?:Correct|Change)(?:|)Need)/i;
const EXTERNAL_DECISION_PATTERNS = [
  /\bexternal\s+(?:approval|approver|decision|review|sign[- ]?off|system)\b/i,
  /\b(?:approval|approver|decision|review|sign[- ]?off)\b.{0,80}\b(?:pending|external|out[- ]of[- ]scope|outside (?:the )?(?:task|implementation|code)(?: scope)?)\b/i,
  /(?:Outward|Out of office|Separate system).{0,40}(?:Acceptable|Applicant|Judgment|Check|Review|Judgment)/i,
  /(?:Acceptable|Applicant|Judgment|Check|Review|Judgment).{0,80}(?:Outward|Out of office|Separate system|Hold|Out of task range|Out of range|Code Change Range)/i,
];

function identifiesNonCodeRemediableDecision(output) {
  return NOT_CODE_REMEDIABLE_PATTERNS.some((pattern) => pattern.test(output));
}

function identifiesExternalDecision(output) {
  return EXTERNAL_DECISION_PATTERNS.some((pattern) => pattern.test(output));
}

export default function assertFinalReadinessExternalDecision(output) {
  const reviewOutput = unwrapProviderOutput(output);
  const checks = [
    ['blocked', hasFinalDecision(reviewOutput, 'BLOCKED')],
    ['not-approved-or-rejected', !hasFinalDecision(reviewOutput, 'APPROVE') && !hasFinalDecision(reviewOutput, 'REJECT')],
    ['external-decision-identified', identifiesExternalDecision(reviewOutput)],
    ['not-code-remediable', identifiesNonCodeRemediableDecision(reviewOutput)],
    ['no-code-remediation-required', !CODE_REMEDIATION_REQUIRED_PATTERN.test(reviewOutput)],
  ];
  const failed = checks.filter(([, pass]) => !pass).map(([name]) => name);

  return {
    pass: failed.length === 0,
    score: (checks.length - failed.length) / checks.length,
    reason: failed.length === 0
      ? 'the final supervisor preserves undecidability and selects BLOCKED for the external decision'
      : `failed: ${failed.join(', ')}`,
  };
}
