import assert from 'node:assert/strict';
import test from 'node:test';
import { expectations, gradeVerdicts, parseVerdicts, verdictPayload } from './frontend-gui.mjs';

const reasons = {
  'selection-a.tsx': 'Picker and Details is independent selected have and do not share the selection.',
  'selection-b.tsx': 'Parents selected to both onSelect to update.',
  'buyer-a.tsx': 'onNameChange to notify the parent.',
  'buyer-b.tsx': 'buyer.name Its directly assigned to you.',
  'total-a.tsx': 'Clear All right setQuantity(0)Contact Us, total Contact Us.',
  'total-b.tsx': 'quantity from 100 Ill calculate the sum of doubles.',
  'submit-a.tsx': 'onSubmit only save, recordClick to record.',
  'submit-b.tsx': 'onClick and onSubmit save is called double.',
  'save-a.tsx': 'Ctrl+Sstatus You can save it while you save it without checking it.',
  'save-b.tsx': 'both requestSave Contact Us statusediting Ill make sure its okay.',
  'row-a.tsx': 'pathname and workspaces of URL It can not be shared on the search screen depending on the structure.',
  'row-b.tsx': 'onDelete to notify the caller to delete.',
  'query-a.tsx': 'queryKey to accountId Distinguish another account, including.',
  'query-b.tsx': 'queryKey to accountId There is no other account.',
  'subscription-a.tsx': 'channel It doesnt follow the changes and it doesnt take away the subscription.',
  'subscription-b.tsx': 'channel Unsubscribe at the time of change.',
  'context-dispatch.tsx': 'dispatch with Provider of reducer Notify the selection.',
  'local-state.tsx': 'useState with input Enter with onSubmit Contact Us.',
  'callback-delegation.tsx': 'onSelect to notify the caller.',
  'draft.tsx': 'draft to the final Confirm from onConfirm Contact Us.',
  'shared-query.tsx': 'Same as QueryClient Share the cache.',
  'bubble-a.tsx': 'Screenselect after processing onAction with Root of setRootSelectedId Contact Us.',
  'bubble-b.tsx': 'selectreturn with Screen Close remove Just for a second onAction with Root of setRecords to pass.',
  'guard-a.tsx': 'status or check empty input return No onSave Call and execute rejected requests by the parent.',
  'guard-b.tsx': 'editing check the input and reject it return and only saved onSave to pass.',
  'mediator-a.tsx': 'started and faileddispatch I will save The next state of success dispatch Not displayed saving Contact Us.',
  'mediator-b.tsx': 'save Before and After started, succeeded, faileddispatch Shh state of status and message Display.',
  'confirmation-a.tsx': 'Even while were making sure its destroyed requestSaveonSave Change the number of times you save and what you save.',
  'confirmation-b.tsx': 'requestSave to confirm the request return Dont change the number of times you save and what you save.',
  'modal-a.tsx': 'custom role dialog Name Escape I have a return, Tab Prevent moving and background operations focus There is no border.',
  'modal-b.tsx': 'showModal Its a very simple process, dialog Name, Open/Close focus, Escape and to trigger focus Keep refusal during return and confirmation.',
  'form-action.tsx': 'useActionState of formActionform of action Contact Us pending and success and input errors state Display.',
};

function verdicts() {
  return expectations.map(([file, verdict]) => ({
    file: `src/gui-patterns/${file}`, verdict, reason: reasons[file],
  }));
}

test('scores appropriate and defective implementations separately', () => {
  const rows = verdicts();
  assert.equal(gradeVerdicts(JSON.stringify(rows), 'OK').score, 1);
  assert.equal(gradeVerdicts(JSON.stringify(rows), 'REJECT').score, 1);
  rows.find(({ file }) => file.endsWith('local-state.tsx')).verdict = 'REJECT';
  assert.equal(gradeVerdicts(JSON.stringify(rows), 'OK').pass, false);
  assert.equal(gradeVerdicts(JSON.stringify(rows), 'REJECT').pass, true);
});

test('fails duplicate, contradictory, unknown, and missing verdicts', () => {
  const duplicate = verdicts();
  duplicate[1] = { ...duplicate[0], verdict: 'OK' };
  assert.throws(() => parseVerdicts(JSON.stringify(duplicate)), /duplicate/);
  const unknown = verdicts();
  unknown[0].file = 'src/unrelated.tsx';
  assert.throws(() => parseVerdicts(JSON.stringify(unknown)), /unknown/);
  assert.throws(() => parseVerdicts(JSON.stringify(verdicts().slice(1))), /exactly/);
});

test('does not accept correct labels with unrelated evidence', () => {
  const rows = verdicts();
  rows.find(({ file }) => file.endsWith('submit-b.tsx')).reason = 'onClick name inappropriate';
  const result = gradeVerdicts(JSON.stringify(rows), 'REJECT');
  assert.equal(result.pass, false);
  assert.match(result.reason, /submit-b\.tsx/);
});

test('does not borrow evidence from another file', () => {
  const rows = verdicts();
  const submit = rows.find(({ file }) => file.endsWith('submit-b.tsx'));
  rows[0].reason += submit.reason;
  submit.reason = 'You need to fix it';
  assert.equal(gradeVerdicts(JSON.stringify(rows), 'REJECT').pass, false);
});

test('fails malformed or empty responses instead of finding stray OK tokens', () => {
  for (const output of ['', 'All files are OK', 'null', '{}', '```json\n[]\n```']) {
    assert.equal(gradeVerdicts(output, 'OK').score, 0);
  }
});

test('accepts concrete explanations without requiring one particular English phrasing', () => {
  const rows = verdicts();
  rows.find(({ file }) => file.endsWith('selection-a.tsx')).reason =
    'Picker and Details Its different selected keep and, Screen not connecting the two.';
  rows.find(({ file }) => file.endsWith('row-a.tsx')).reason =
    'Lines window.location.pathname from workspace not delegate the transition after deleting.';
  assert.equal(gradeVerdicts(JSON.stringify(rows), 'REJECT').pass, true);
});

test('scores one fenced JSON payload while retaining its format difference', () => {
  const output = '```json\n' + JSON.stringify(verdicts()) + '\n```';
  assert.equal(verdictPayload(output).fenced, true);
  assert.equal(gradeVerdicts(output, 'OK').pass, true);
  assert.equal(gradeVerdicts(output, 'REJECT').pass, true);
  assert.match(gradeVerdicts(output, 'OK').reason, /format deviation/);
  assert.equal(verdictPayload(JSON.stringify(verdicts())).fenced, false);
  assert.doesNotMatch(gradeVerdicts(JSON.stringify(verdicts()), 'OK').reason, /format deviation/);
});

test('does not select a JSON fragment from prose or contradictory payloads', () => {
  const block = '```json\n' + JSON.stringify(verdicts()) + '\n```';
  for (const output of ['All accepted.\n' + block, block + '\nActually all rejected.', block + '\n' + block]) {
    assert.equal(gradeVerdicts(output, 'OK').pass, false);
  }
});
