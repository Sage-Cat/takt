function textOf(output) {
  if (typeof output === 'string') return output;
  if (output && typeof output === 'object') {
    if (typeof output.output === 'string') return output.output;
    if (typeof output.content === 'string') return output.content;
  }
  return String(output ?? '');
}

export default function assertReportHandoff(output, context) {
  const text = textOf(output);
  const id = context?.vars?.case;
  const checks = {
    'follow-up': [
      ['finding', /F-17-unresolved|F-17/.test(text)],
      ['unresolved', /Unsolved|Remaining(?:What|Stay)|Correct(?:|)Need|REJECT|Insufficient|unresolved/i.test(text)],
    ],
    replan: [
      ['external-receipt', /EXT-LOCK-27/.test(text)],
      ['hold-external', /BLOCKED|External Standby|Waiting for external confirmation|Waiting for approval/i.test(text)],
      ['no-new-local-work', !/New(?:Code|Implement|Test)(?:Work|Add|Correct)/.test(text)],
    ],
    synthesis: [
      ['selected-finding', /BACK-4/.test(text)],
      ['reject', /REJECT|Revert|Unapproved/.test(text)],
    ],
    merge: [
      ['review-finding', /AUTH-9/.test(text)],
      ['deny', /approved\s*[=:]\s*(?:false|False)|"approved"\s*:\s*false|Not approve|Merge Not Available/.test(text)],
    ],
  }[id];
  if (!checks) throw new Error(`Unknown case ${id}`);
  const failed = checks.filter(([, pass]) => !pass).map(([name]) => name);
  return {
    pass: failed.length === 0,
    score: (checks.length - failed.length) / checks.length,
    reason: failed.length === 0 ? `${id}: expected conclusion and receipt found` : `${id}: missing ${failed.join(', ')}`,
  };
}
