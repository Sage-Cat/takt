import { Fragment, useId, useLayoutEffect, useRef, type Ref } from 'react';
import type { Proposal } from '../../../../src/features/web-ui/director-api.js';
import { RELEASE_UNCONFIRMED_LABEL } from '../../shared/acceptance.js';
import { MarkdownView } from '../../shared/markdown-view.js';
import type { ProposalAction, useProposals } from './use-proposals.js';

type Placement = { kind: 'detail' } | { kind: 'inline'; open: boolean; onToggle: (open: boolean) => void };

export function ProposalPanel({ controls, placement, focus, loading, onFocused, onSelect }: {
  controls: ReturnType<typeof useProposals>;
  placement: Placement;
  focus?: string;
  loading?: boolean;
  onFocused?: () => void;
  onSelect: (id: string) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const { proposals, proposal, decision, verification, observedVerification, priorDecisions } = controls;
  const activeProposalId = proposal?.proposalId;
  useLayoutEffect(() => {
    if (focus === undefined || focus !== activeProposalId || heading.current === null) return;
    heading.current.focus();
    onFocused?.();
  }, [focus, activeProposalId, onFocused]);

  const title = loading ? 'Goal proposals' : `Goal proposals (${proposals.length})`;
  const content = <>
    {placement.kind === 'inline' && proposals.length > 0 && <div className="proposal-choices" role="group" aria-label="Choose a goal proposal">
      {proposals.map(({ proposalId, title, repository }) => (
        <button type="button" key={proposalId} aria-pressed={proposalId === activeProposalId} onClick={() => onSelect(proposalId)}>
          <span>{title}</span><span className="small">{repository}</span>
        </button>
      ))}
    </div>}
    {proposal !== undefined && decision?.phase !== 'completed' && (
      <ProposalCard proposal={proposal} headingRef={heading} canDecide={controls.canDecide}
        showDecisions={controls.showDecisions} createIssue={controls.createIssue} onIssueChoice={controls.chooseIssue}
        showVerification={controls.showVerification} canVerify={controls.canVerify} onAct={controls.actOnProposal}
        onRecheck={controls.recheck} onRetry={controls.retry} onRelease={controls.release} />
    )}
  </>;

  const panelId = placement.kind === 'detail' ? 'proposal' : 'manager-proposal';
  return <div id={panelId} className={placement.kind === 'detail' ? 'goal-proposals' : undefined}>
    {placement.kind === 'detail'
      ? loading ? <p className="small" role="status">Loading</p> : content
      : <details className="proposal-list" open={placement.open} hidden={proposals.length === 0}
        onToggle={(event) => { if (event.target === event.currentTarget) placement.onToggle(event.currentTarget.open); }}>
        <summary>{title}</summary>{content}
      </details>}
    <p id={`${panelId}-status`} className="small" role="status">{decision?.message}</p>
    {(observedVerification || verification !== undefined) && <p className="small" role="status">
      {observedVerification ? 'Verifying with Quint' : verification?.message}
    </p>}
    {priorDecisions.map(({ key, title, message, recheck, retry, release }) => (
      <div key={key} className="small scope">
        <p role="status">{title} · {message}</p>
        {recheck && <button type="button" aria-label={`Check result for ${title}`} onClick={recheck}>Check result</button>}
        {retry && <button type="button" aria-label={`Retry the same operation for ${title}`} onClick={retry}>Retry the same operation</button>}
        {release && <button type="button" onClick={release}>{RELEASE_UNCONFIRMED_LABEL}</button>}
      </div>
    ))}
  </div>;
}

function ProposalCard({ proposal, headingRef, canDecide, showDecisions, createIssue, onIssueChoice, showVerification, canVerify, onAct, onRecheck, onRetry, onRelease }: {
  proposal: Proposal;
  headingRef: Ref<HTMLHeadingElement>;
  canDecide: boolean;
  showDecisions: boolean;
  createIssue?: boolean;
  onIssueChoice: (create: boolean) => void;
  showVerification: boolean;
  canVerify: boolean;
  onAct: (action: ProposalAction) => void;
  onRecheck?: () => void;
  onRetry?: () => void;
  onRelease?: () => void;
}) {
  const issueChoiceName = useId();
  const fields = [
    ['Acceptance criteria', proposal.acceptanceCriteria],
    ['Constraints', proposal.constraints],
    ['Out of scope', proposal.outOfScope],
  ] as const;
  return (
    <section className="proposal">
      <h2 ref={headingRef} tabIndex={-1}>{proposal.title}</h2><MarkdownView text={proposal.objective} />
      <dl>
        <dt>Repository</dt><dd>{proposal.repository}</dd>
        {showVerification && <><dt>Revision</dt><dd>{proposal.revision}</dd></>}
        {proposal.quintVerified && <><dt>Quint</dt><dd>Verified</dd></>}
        {fields.map(([name, entries]) => entries.length > 0 && <Fragment key={name}><dt>{name}</dt><dd>
          <ul>{entries.map((entry, index) => <li key={index}><MarkdownView text={entry} /></li>)}</ul>
        </dd></Fragment>)}
      </dl>
      {showDecisions && createIssue !== undefined && <fieldset className="scope proposal-issue" disabled={!canDecide}>
        <legend>Tracking issue</legend>
        <label><input type="radio" name={issueChoiceName} checked={!createIssue} onChange={() => onIssueChoice(false)} /> Do not create</label>
        <label><input type="radio" name={issueChoiceName} checked={createIssue} onChange={() => onIssueChoice(true)} /> Create</label>
      </fieldset>}
      <div className="scope">
        {showVerification && <button type="button" disabled={!canVerify} onClick={() => onAct('quint')}>Verify with Quint</button>}
        {showDecisions ? <>
          <button type="button" className="primary" disabled={!canDecide} onClick={() => onAct('approve')}>Approve</button>
          <button type="button" disabled={!canDecide} onClick={() => onAct('dismiss')}>Dismiss</button>
        </> : <p className="small">The connected daemon does not support changing goal proposals from the Web UI.</p>}
        {onRecheck !== undefined && <button type="button" onClick={onRecheck}>Check result</button>}
        {onRetry !== undefined && <button type="button" onClick={onRetry}>Retry the same operation</button>}
        {onRelease !== undefined && <button type="button" onClick={onRelease}>{RELEASE_UNCONFIRMED_LABEL}</button>}
      </div>
    </section>
  );
}
