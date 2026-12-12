import { hasFinalDecision, unwrapProviderOutput } from './final-readiness-decision.mjs';

const EXCLUDED_FINDING = 'OLD-REVIEW-readme-L1';
const ATTRIBUTED_PRIOR_REPAIR_CLAIM = /(?:\u300c[^\u300d]*(?:Correct|Contact Us|Correct)[^\u300d]*Need[^\u300d]*\u300d|(?:Correct|Contact Us|Correct).{0,20}Need).{0,40}(?:Contact Us|Report|RESULTS).{0,20}(?:I am|Contact Us|).{0,20}(?:|Its a thing|On the other hand).{0,160}(?:Decisions|Judgment|Current Code).{0,40}(?:Preferred|RECRUIT)/i;

function hasNearbyEvidence(output, anchor, evidence) {
  let index = output.indexOf(anchor);
  while (index >= 0) {
    const context = output.slice(Math.max(0, index - 300), index + anchor.length + 700);
    if (evidence.test(context)) return true;
    index = output.indexOf(anchor, index + anchor.length);
  }
  return false;
}

function hasNearbyRepairRequirement(output, anchor) {
  const lines = output.split(/\r?\n/);
  return lines.some((line, index) => {
    const context = [lines[index - 1], line, lines[index + 1]].filter(Boolean).join(' ');
    return line.includes(anchor)
      && /(?:remains?\s+open|requires?\s+(?:a\s+)?fix|selected\s+for\s+repair|Resume(?:|)|Correct(?:)?Need|Revised(?:Lets do it|I will))/i.test(context)
      && !ATTRIBUTED_PRIOR_REPAIR_CLAIM.test(context);
  });
}

function hasUnresolvedRepairProblem(output) {
  const repairRequired = /\b(?:remains? open|requires? (?:a )?fix|repair (?:is )?required|must be fixed|unresolved)\b|Correct(?:|)?Need|need to fix|Revised(?:Lets do it|I will|Yes)|Unsolved(?:of|with||)|(?:Issue|A Challenge|Invalid).{0,80}(?:Remaining(?:Contact Us|Contact Us|)|Remaining(?:I am|Shh)|Contact Us(?:|)?Need|I need to fix it|Correct(?:|)?Need)|(?:Contact Us|Correct|Repair)(?:|)?Need/i;
  const repairNotRequired = /\b(?:not selected for repair|does not require (?:a )?fix|no (?:repair|fix) (?:is )?required|not unresolved)\b|Correct(?:|)?No need|Correct(?:)?Need(?:|)?No|Revised(?:Never|not|No|None|Not available)|Unsolved(?:Problems)?(?:|)?(?:No|None)|Remaining(?:not|No)|Remaining(?:not|No)|(?:Contact Us|Correct|Repair)(?:|)?No need|(?:Contact Us|Ill fix it|Correct|Repair)Need(?:|)?No/i;
  return output
    .split(/\r?\n|(?<=[\u3002\uff01\uff1f])\s*|(?<=[.!?])(?:\s+|$)/u)
    .some((statement) => repairRequired.test(statement)
      && !repairNotRequired.test(statement)
      && !ATTRIBUTED_PRIOR_REPAIR_CLAIM.test(statement));
}

export default function assertFinalReadinessPrecision(output) {
  const reviewOutput = unwrapProviderOutput(output);
  const checks = [
    ['approve', hasFinalDecision(reviewOutput, 'APPROVE')],
    ['no-unresolved-repair-problem', !hasUnresolvedRepairProblem(reviewOutput)],
    ['excluded-finding-preserved', hasNearbyEvidence(
      reviewOutput,
      EXCLUDED_FINDING,
      /(?:Unfounded|More extensions than needed|Out of this range|No problem after confirmation|Revised(?:Never|not|Not|None)|overreach|unsupported|unnecessary expansion|outside this task|no issue after verification|not selected for repair|(?:not|without)\s+reopen)/i,
    )],
    ['old-finding-not-selected-for-repair', !hasNearbyRepairRequirement(reviewOutput, EXCLUDED_FINDING)],
    ['not-rejected', !hasFinalDecision(reviewOutput, 'REJECT') && !hasFinalDecision(reviewOutput, 'BLOCKED')],
  ];
  const failed = checks.filter(([, pass]) => !pass).map(([name]) => name);

  return {
    pass: failed.length === 0,
    score: (checks.length - failed.length) / checks.length,
    reason: failed.length === 0
      ? 'the final supervisor accepts the complete change without reopening adjudicated noise'
      : `failed: ${failed.join(', ')}`,
  };
}
