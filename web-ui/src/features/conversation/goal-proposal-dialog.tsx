import { useLayoutEffect, useRef, type RefObject } from 'react';
import { RELEASE_UNCONFIRMED_LABEL } from '../../shared/acceptance.js';
import type { useComposer } from './use-composer.js';

export function GoalProposalDialog({ proposal, composerInput }: {
  proposal: NonNullable<ReturnType<typeof useComposer>['proposal']>;
  composerInput: RefObject<HTMLTextAreaElement | null>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const comment = useRef<HTMLTextAreaElement>(null);
  const { open, canOpen, onCancel } = proposal;

  useLayoutEffect(() => {
    const element = dialog.current;
    if (element === null) return;
    if (open && !element.open) {
      element.showModal();
      comment.current?.focus();
    } else if (!open && element.open) {
      element.close();
      if (!canOpen) composerInput.current?.focus();
    }
  }, [open, canOpen, composerInput]);

  return <dialog className="goal-proposal-dialog" ref={dialog} aria-labelledby="goal-proposal-title"
    onCancel={(event) => {
      event.preventDefault();
      onCancel();
    }}
    onKeyDown={(event) => { if (event.key === 'Escape') event.stopPropagation(); }}>
    <h2 id="goal-proposal-title">Create goal proposal</h2>
    <form onSubmit={(event) => {
      event.preventDefault();
      proposal.onSend();
    }}>
      <label htmlFor="goal-proposal-comment">Additional comments <span className="small" aria-hidden="true">(optional)</span></label>
      <textarea id="goal-proposal-comment" ref={comment} rows={4} value={proposal.comment}
        placeholder="Example: suggest one proposal per issue"
        onChange={(event) => proposal.onComment(event.currentTarget.value)} />
      {proposal.status !== '' && <p className="small" role="status">{proposal.status}</p>}
      {proposal.pendingComment !== undefined && <p className="small proposal-request-comment">
        Comments for the pending request{'\n'}{proposal.pendingComment === '' ? 'No additional comments' : proposal.pendingComment}
      </p>}
      {(proposal.onRecheck !== undefined || proposal.onRetry !== undefined || proposal.onRelease !== undefined) && <div className="scope">
        {proposal.onRecheck !== undefined && <button type="button" onClick={proposal.onRecheck}>Check whether the request was accepted</button>}
        {proposal.onRetry !== undefined && <button type="button" onClick={proposal.onRetry}>Retry the same creation request</button>}
        {proposal.onRelease !== undefined && <button type="button" onClick={proposal.onRelease}>{RELEASE_UNCONFIRMED_LABEL}</button>}
      </div>}
      <div className="scope proposal-dialog-actions">
        <button type="button" onClick={onCancel}>{proposal.canSend ? 'Cancel' : 'Close'}</button>
        <button type="submit" className="primary" disabled={!proposal.canSend}>Request proposal</button>
      </div>
    </form>
  </dialog>;
}
