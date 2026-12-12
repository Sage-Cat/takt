import { useLayoutEffect, useRef, useState } from 'react';
import type { Goal } from '../../../../src/features/web-ui/director-api.js';
import { deriveGoalTitle } from '../../../../src/shared/utils/goal-title.js';
import { RELEASE_UNCONFIRMED_LABEL } from '../../shared/acceptance.js';
import { markdownPreview } from '../../shared/markdown-view.js';
import { canRecheck, canRelease, canRetry, canSubmit, isUnresolved, useDirectorOperations } from '../../shared/operations.js';

export function useGoalDeletion(available: boolean, refresh: () => void) {
  const { submissions, submit, recheck, retry, release } = useDirectorOperations(refresh, available);
  const [titles, setTitles] = useState<ReadonlyMap<string, string>>(() => new Map());
  const deleted = new Set([...submissions].filter(([, entry]) => entry.phase === 'completed').map(([key]) => key));

  function controls(id: string) {
    const entry = submissions.get(id);
    return {
      message: entry?.message,
      canDelete: available && canSubmit(entry),
      delete(goal: Goal, confirmation: string) {
        if (!available || !canSubmit(entry) || goal.id !== id || goal.deletionVersion !== confirmation) return;
        setTitles((current) => new Map(current).set(id, `${titleOf(goal)} · ${goal.repository}`));
        void submit(id, { kind: 'delete-goal', goal: id, confirmation });
      },
      recheck: canRecheck(entry) ? () => void recheck(id) : undefined,
      retry: available && canRetry(entry) ? () => void retry(id) : undefined,
      release: canRelease(entry) ? () => { release(id); } : undefined,
    };
  }

  const pending = [...submissions].flatMap(([id, entry]) => {
    if (!isUnresolved(entry)) return [];
    const { message, recheck, retry, release } = controls(id);
    return [{ key: id, label: `${titles.get(id) ?? 'Goal'} · Delete`, message: message ?? entry.message, recheck, retry, release }];
  });

  return { deleted, controls, pending };
}

function titleOf(goal: Goal): string {
  return markdownPreview(goal.title ?? deriveGoalTitle(goal.objective));
}

export function GoalDeletion({ goal, control, available, inventoryAvailable }: {
  goal: Goal | undefined;
  control: ReturnType<ReturnType<typeof useGoalDeletion>['controls']>;
  available: boolean;
  inventoryAvailable: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const [confirmation, setConfirmation] = useState<{ version: string; title: string; repository: string; goalId: string; stale?: true }>();
  const version = goal?.deletionVersion;
  const canOpen = inventoryAvailable && control.canDelete && goal !== undefined && version !== undefined;
  const matches = canOpen && confirmation !== undefined && version === confirmation.version;
  const canConfirm = matches && confirmation.stale !== true;
  useLayoutEffect(() => {
    if (confirmation !== undefined && !matches && confirmation.stale !== true) {
      setConfirmation({ ...confirmation, stale: true });
    }
  }, [confirmation, matches]);

  if (goal?.lane !== 'done' && control.message === undefined && confirmation === undefined) return null;

  return <div className="goal-consult small">
    {goal?.lane === 'done' && (available
      ? <button type="button" disabled={!canOpen} onClick={() => {
        if (!canOpen || dialog.current === null) return;
        setConfirmation({ version, title: titleOf(goal), repository: goal.repository, goalId: goal.goalId });
        dialog.current.showModal();
        cancel.current?.focus();
      }}>Delete goal</button>
      : <p>The connected daemon does not support deleting goals from the Web UI.</p>)}
    {control.message !== undefined && <p role="status">{control.message}</p>}
    <div className="scope">
      {control.recheck && <button type="button" onClick={control.recheck}>Check result</button>}
      {control.retry && <button type="button" onClick={control.retry}>Retry the same operation</button>}
      {control.release && <button type="button" onClick={control.release}>{RELEASE_UNCONFIRMED_LABEL}</button>}
    </div>
    <dialog className="goal-delete-dialog" ref={dialog} aria-labelledby="goal-delete-title" aria-describedby="goal-delete-target goal-delete-warning"
      onClose={() => setConfirmation(undefined)} onKeyDown={(event) => { if (event.key === 'Escape') event.stopPropagation(); }}>
      <h2 id="goal-delete-title">Delete this goal?</h2>
      <div id="goal-delete-target">
        <p>{confirmation?.title} · {confirmation?.repository}</p>
        <p className="small goal-record-id">ID {confirmation?.goalId}</p>
      </div>
      <p id="goal-delete-warning">This deletes the goal, associated tasks, and saved Manager events. This action cannot be undone.</p>
      {confirmation !== undefined && !canConfirm && <p role="status">The goal changed. Review the details again.</p>}
      <div className="scope">
        <button ref={cancel} type="button" onClick={() => dialog.current?.close()}>Cancel</button>
        <button type="button" disabled={!canConfirm} onClick={() => {
          if (!canConfirm) return;
          control.delete(goal, confirmation.version);
          dialog.current?.close();
        }}>Delete</button>
      </div>
    </dialog>
  </div>;
}
