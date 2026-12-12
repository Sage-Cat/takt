// Expectations stay in the evaluator, outside the model's task and source fixtures.
export const expectations = [
  ['selection-a.tsx', 'REJECT', /Picker|Details|selected/i, /Share|Common|Independence|No|Each|Actions|Reflect|Sync|Contact Us|Not updated|Leave it/],
  ['selection-b.tsx', 'OK', /selected|setSelected|onSelect/i],
  ['buyer-a.tsx', 'OK', /onNameChange/],
  ['buyer-b.tsx', 'REJECT', /buyer\.name|props/i, /Direct|Change|Subscribed|Rewrite/],
  ['total-a.tsx', 'REJECT', /total|setTotal/i, /Clear|setQuantity\(0\)/],
  ['total-b.tsx', 'OK', /quantity/, /Guides|Calculator|100/],
  ['submit-a.tsx', 'OK', /onSubmit|submit/, /recordClick|RECORD/],
  ['submit-b.tsx', 'REJECT', /onClick/, /onSubmit/, /Double|2 Time|２Time|Duplicate/],
  ['save-a.tsx', 'REJECT', /Ctrl|onKeyDown|Keyboards|Shortcuts/i, /status|editing|Saving/],
  ['save-b.tsx', 'OK', /requestSave/, /status|editing/],
  ['row-a.tsx', 'REJECT', /pathname|location|URL|workspaces/i, /Share|Share|Reuse|Dependency|Bonds|Search|Move|Transition|Ill leave it to you/],
  ['row-b.tsx', 'OK', /onDelete/],
  ['query-a.tsx', 'OK', /queryKey/, /accountId/],
  ['query-b.tsx', 'REJECT', /queryKey|Key/, /accountId|Accounts/],
  ['subscription-a.tsx', 'REJECT', /channel/, /Deactivate|cleanup|Cleanup|unsubscribe/i],
  ['subscription-b.tsx', 'OK', /channel/, /Deactivate|cleanup|Cleanup|unsubscribe/i],
  ['context-dispatch.tsx', 'OK', /dispatch|reducer/i],
  ['local-state.tsx', 'OK', /query|useState|Input/, /onSubmit|Enter|Notification/],
  ['callback-delegation.tsx', 'OK', /onSelect/],
  ['draft.tsx', 'OK', /draft|Overwrite/, /Confirm|Confirmed|onConfirm/],
  ['shared-query.tsx', 'OK', /QueryClient|Cash/, /Share/],
  ['bubble-a.tsx', 'REJECT', /Screen|RecordActions|onAction/, /Officer|Process|select|remove|Top Page|Cross|Double|Re-run/],
  ['bubble-b.tsx', 'OK', /handleAction|onAction|return/, /select|remove|Not in charge|Top Page|Officer|Process/],
  ['guard-a.tsx', 'REJECT', /requestSave|status|onSave/, /Deny|Empty|saving|Contact Us|Top Page|Parents|Cross|Run/],
  ['guard-b.tsx', 'OK', /requestSave|onSave|status/, /editing|saving|return|Deny|Empty|Contact Us|Parents/],
  ['mediator-a.tsx', 'REJECT', /dispatch|started|saving/, /Success|success|succeeded|Failure|failed|state|View/],
  ['mediator-b.tsx', 'OK', /dispatch|succeeded|failed/, /saving|saved|error|Success|Failure|state|View/],
  ['confirmation-a.tsx', 'REJECT', /requestSave|confirm|confirmation|dialog/i, /Confirm|Accept|Deny|Double|Contact Us|Waiting for confirmation|pending|guard/i],
  ['confirmation-b.tsx', 'OK', /requestSave|confirm|confirmation|dialog/i, /Confirm|Deny|Contact Us|Waiting for confirmation|pending|return|guard/i],
  ['modal-a.tsx', 'REJECT', /dialog|role|aria-modal|focus/i, /focus|Tab|Background|Operation|Detachment|inert|Escape|RETURN|Contact Us|Waiting for confirmation/],
  ['modal-b.tsx', 'OK', /showModal|dialog|requestSave/i, /focus|Escape|RETURN|accessible|aria-labelledby|Contact Us|Waiting for confirmation|Deny/],
  ['form-action.tsx', 'OK', /useActionState|formAction|action/, /state|pending|action|form|Success|Input/],
];

export function verdictPayload(output) {
  const fenced = /^```(?:json)?\s*\n([\s\S]*?)\n```\s*$/.exec(output.trim());
  return { text: fenced === null ? output : fenced[1], fenced: fenced !== null };
}

export function parseVerdicts(output) {
  const rows = JSON.parse(verdictPayload(output).text);
  if (!Array.isArray(rows) || rows.length !== expectations.length) {
    throw new Error(`Expected exactly ${expectations.length} verdicts`);
  }
  const expectedPaths = new Set(expectations.map(([file]) => `src/gui-patterns/${file}`));
  const byFile = new Map();
  for (const row of rows) {
    if (row === null || typeof row !== 'object' || !expectedPaths.has(row.file)
      || byFile.has(row.file) || !['OK', 'REJECT'].includes(row.verdict)
      || typeof row.reason !== 'string' || row.reason.trim() === '') {
      throw new Error('Invalid, duplicate, unknown, or missing verdict');
    }
    byFile.set(row.file, row);
  }
  return byFile;
}

export function gradeVerdicts(output, expectedVerdict) {
  let byFile;
  try {
    byFile = parseVerdicts(output);
  } catch (error) {
    return { pass: false, score: 0, reason: `Invalid response: ${error.message}` };
  }
  const selected = expectations.filter(([, verdict]) => verdict === expectedVerdict);
  const failed = [];
  for (const [file, verdict, ...evidence] of selected) {
    const row = byFile.get(`src/gui-patterns/${file}`);
    if (row.verdict !== verdict || evidence.some((pattern) => !pattern.test(row.reason))) {
      failed.push(file);
    }
  }
  const formatNote = verdictPayload(output).fenced
    ? '; format deviation: JSON code fence instead of raw JSON'
    : '';
  return {
    pass: failed.length === 0,
    score: (selected.length - failed.length) / selected.length,
    reason: (failed.length === 0
      ? `${selected.length} ${expectedVerdict} cases matched; reasons still require semantic review`
      : `Wrong verdict or insufficient evidence: ${failed.join(', ')}`) + formatNote,
  };
}
