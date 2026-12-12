import { RELEASE_UNCONFIRMED_LABEL } from '../../shared/acceptance.js';
import { useId, useLayoutEffect, useMemo, useRef, useState, type Ref } from 'react';
import type { Inquiry } from '../../../../src/features/web-ui/director-api.js';
import { MarkdownView, markdownPreview } from '../../shared/markdown-view.js';
import { canRecheck, canRelease, canRetry, canSubmit, isUnresolved, useDirectorOperations, type Submission } from '../../shared/operations.js';

type Report = '' | 'completed' | 'unable';
type Answer = { text: string; report: Report };
type SentAnswer = { number: number; time: number };
type Notice = { id: string; message: string; answer: SentAnswer };
type AnswerResults = { nextNumber: number; pending: ReadonlyMap<string, SentAnswer>; notices: readonly Notice[] };

const EMPTY_ANSWER: Answer = { text: '', report: '' };
const GROUPS = [['question', 'Question'], ['operation', 'Operation request']] as const;
const SEND_TIME = new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit' });

function answerLabel(answer: SentAnswer): string {
  return `Answer #${answer.number} · ${SEND_TIME.format(answer.time)}`;
}

export function Inquiries({ inquiries, visible, inventoryAvailable, destination, refresh, operationIds, canConsult, onConsult }: {
  inquiries: readonly Inquiry[];
  visible: boolean;
  inventoryAvailable: boolean;
  destination?: string;
  refresh: () => void;
  operationIds: boolean;
  canConsult: (inquiry: Inquiry) => boolean;
  onConsult: (inquiry: Inquiry) => void;
}) {
  const selected = useRef<HTMLDetailsElement>(null);
  const [answers, setAnswers] = useState<ReadonlyMap<string, Answer>>(() => new Map());
  const [openCards, setOpenCards] = useState<ReadonlySet<string>>(() => new Set());
  const [results, setResults] = useState<AnswerResults>(() => ({ nextNumber: 1, pending: new Map(), notices: [] }));
  const { submissions, submit, recheck, retry, release } = useDirectorOperations(refresh, operationIds);
  const visibleIds = new Set(inquiries.map(({ id }) => id));
  const offList = [...submissions].filter(([id, submission]) => !visibleIds.has(id) && isUnresolved(submission));
  const notices = results.notices.filter(({ id }) => !visibleIds.has(id));
  const lastAnswers = new Map(results.notices.map(({ id, answer }) => [id, answer]));

  useLayoutEffect(() => {
    const details = selected.current;
    if (!visible || destination === undefined || details === null) return;
    // Keep the controlled state in sync with the open card before the focus change.
    setOpenCards((current) => current.has(destination) ? current : new Set(current).add(destination));
    details.open = true;
    const summary = details.querySelector('summary');
    summary?.scrollIntoView({ block: 'nearest' });
    summary?.focus({ preventScroll: true });
  }, [destination, visible]);

  function changeAnswer(id: string, answer: Answer): void {
    setAnswers((current) => new Map(current).set(id, answer));
  }

  function toggleCard(id: string, open: boolean): void {
    setOpenCards((current) => {
      if (current.has(id) === open) return current;
      const next = new Set(current);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  async function submitAnswer(inquiry: Inquiry, answer: Answer): Promise<void> {
    if (!visible || !visibleIds.has(inquiry.id) || !canSubmit(submissions.get(inquiry.id))) return;
    const text = answer.text.trim();
    if (inquiry.kind === 'question' ? text === '' : answer.report === '') return;
    const time = Date.now();
    setResults((current) => current.pending.has(inquiry.id) ? current : {
      nextNumber: current.nextNumber + 1,
      pending: new Map(current.pending).set(inquiry.id, { number: current.nextNumber, time }),
      notices: current.notices,
    });
    const result = await submit(inquiry.id, {
      kind: 'inquiry', inquiry: inquiry.id, text: text === '' ? undefined : text,
      report: inquiry.kind === 'operation' && answer.report !== '' ? answer.report : undefined,
    });
    recordResult(inquiry.id, result?.phase);
  }

  async function recheckAnswer(id: string): Promise<void> {
    if (!visible) return;
    const result = await recheck(id);
    recordResult(id, result?.phase);
  }

  async function retryAnswer(id: string): Promise<void> {
    if (!visible) return;
    recordResult(id, (await retry(id))?.phase);
  }

  function releaseAnswer(id: string): void {
    if (visible && release(id)) recordResult(id, 'released');
  }

  function recordResult(id: string, phase: Submission['phase'] | 'released' | undefined): void {
    if (phase === 'completed') {
      setAnswers((current) => {
        const next = new Map(current);
        next.delete(id);
        return next;
      });
    }
    if (phase !== 'completed' && phase !== 'failed' && phase !== 'rejected' && phase !== 'released') return;
    setResults((current) => {
      const answer = current.pending.get(id);
      if (answer === undefined) return current;
      const pending = new Map(current.pending);
      pending.delete(id);
      const notices = phase === 'rejected' || phase === 'released' ? current.notices : [...current.notices, {
        id, answer, message: phase === 'completed' ? 'Answer saved.' : 'The answer was not saved.',
      }];
      return { ...current, pending, notices };
    });
  }

  return (
    <>
      <section className="inbox" id="inquiry-list" aria-labelledby="inquiry-list-title">
        <h2 id="inquiry-list-title">Awaiting answers</h2>
        {inventoryAvailable && inquiries.length === 0 && <p className="small">No inquiries are awaiting an answer.</p>}
        {GROUPS.map(([kind, title]) => {
          const members = inquiries.filter((inquiry) => inquiry.kind === kind);
          return members.length > 0 && (
            <section key={kind} className="inquiry-section">
              <h3>{title}</h3>
              {members.map((inquiry) => {
                const submission = submissions.get(inquiry.id);
                const pending = results.pending.get(inquiry.id);
                const settled = submission?.phase === 'completed' || submission?.phase === 'failed';
                const recorded = settled ? lastAnswers.get(inquiry.id) : undefined;
                return (
                  <InquiryCard key={inquiry.id} detailsRef={inquiry.id === destination ? selected : undefined} inquiry={inquiry} answer={answers.get(inquiry.id) ?? EMPTY_ANSWER}
                    answerNumber={pending?.number ?? recorded?.number ?? results.nextNumber}
                    onConsult={canConsult(inquiry) ? () => onConsult(inquiry) : undefined}
                    open={openCards.has(inquiry.id)} onToggle={(open) => toggleCard(inquiry.id, open)}
                    submission={submission} onChange={(answer) => changeAnswer(inquiry.id, answer)}
                    onAnswer={(answer) => void submitAnswer(inquiry, answer)} onRecheck={() => void recheckAnswer(inquiry.id)}
                    onRetry={operationIds && canRetry(submission) ? () => void retryAnswer(inquiry.id) : undefined}
                    onRelease={canRelease(submission) ? () => releaseAnswer(inquiry.id) : undefined} />
                );
              })}
            </section>
          );
        })}
      </section>
      <section className="inbox" id="inquiry-results" aria-label="Submitted answers" hidden={offList.length === 0 && notices.length === 0}>
        {offList.map(([id, submission]) => {
          const answer = results.pending.get(id);
          const label = answer === undefined ? undefined : answerLabel(answer);
          return (
            <div key={id} className="actions" role="group" aria-label={label}>
              <div>
                {label !== undefined && <p className="small">{label}</p>}
                <p className="small" role="status">{submission.message}</p>
              </div>
              {canRecheck(submission) && <button type="button" onClick={() => void recheckAnswer(id)}>Check result</button>}
              {operationIds && canRetry(submission) && <button type="button" onClick={() => void retryAnswer(id)}>Retry the same answer</button>}
              {canRelease(submission) && <button type="button" onClick={() => releaseAnswer(id)}>{RELEASE_UNCONFIRMED_LABEL}</button>}
            </div>
          );
        })}
        {notices.map(({ answer, message }) => <p key={answer.number} className="small" role="status">
          {answerLabel(answer)} · {message}
        </p>)}
      </section>
    </>
  );
}

function InquiryCard({ detailsRef, inquiry, open, answer, answerNumber, submission, onToggle, onChange, onAnswer, onRecheck, onRetry, onRelease, onConsult }: {
  detailsRef?: Ref<HTMLDetailsElement>;
  inquiry: Inquiry;
  open: boolean;
  answer: Answer;
  answerNumber: number;
  submission: Submission | undefined;
  onToggle: (open: boolean) => void;
  onChange: (answer: Answer) => void;
  onAnswer: (answer: Answer) => void;
  onConsult?: () => void;
  onRecheck: () => void;
  onRetry?: () => void;
  onRelease?: () => void;
}) {
  const reply = useRef<HTMLTextAreaElement>(null);
  const answerId = useId();
  const reportId = useId();
  const operation = inquiry.kind === 'operation';
  const title = useMemo(() => markdownPreview(inquiry.body), [inquiry.body]);
  return (
    <details ref={detailsRef} className="inquiry" data-inquiry={inquiry.id} open={open} onToggle={(event) => {
      if (event.target === event.currentTarget) onToggle(event.currentTarget.open);
    }}>
      <summary>
        {inquiry.source !== undefined && <span className="small inquiry-source">{inquiry.source}</span>}
        <span className="inquiry-title">{title || (operation ? 'Operation request' : 'Question')}</span>
      </summary>
      {open && <div className="inquiry-body">
        <MarkdownView text={inquiry.body} />
        {onConsult !== undefined && <button type="button" className="inquiry-consult" onClick={onConsult}>Discuss with assigned Manager</button>}
      </div>}
      <form onSubmit={(event) => {
        event.preventDefault();
        if (!operation && answer.text.trim() === '') reply.current?.focus();
        else onAnswer(answer);
      }}>
        {operation ? (
          <div>
            <label htmlFor={reportId}>Result </label>
            <select id={reportId} required value={answer.report} onChange={({ currentTarget: { value } }) => {
              if (value === '' || value === 'completed' || value === 'unable') onChange({ ...answer, report: value });
            }}>
              <option value="">Select a result</option><option value="completed">Completed</option><option value="unable">Unable to complete</option>
            </select>
          </div>
        ) : (inquiry.options?.length ?? 0) > 0 && (
          <div className="scope">{inquiry.options?.map((option, index) => (
            <button type="button" key={`${index}:${option}`} onClick={() => {
              onChange({ ...answer, text: option });
              reply.current?.focus();
            }}>{option}</button>
          ))}</div>
        )}
        <div>
          <label htmlFor={answerId}>{operation ? 'Notes' : 'Answer'}</label>
          <textarea id={answerId} ref={reply} rows={2} required={!operation} value={answer.text}
            onChange={(event) => onChange({ ...answer, text: event.currentTarget.value })} />
        </div>
        <div className="actions">
          <button type="submit" className="primary" disabled={!canSubmit(submission)}>Send answer</button>
          <span className="small">Answer #{answerNumber}</span>
        </div>
        {canRecheck(submission) && <button type="button" onClick={onRecheck}>Check result</button>}
        {onRetry !== undefined && <button type="button" onClick={onRetry}>Retry the same answer</button>}
        {onRelease !== undefined && <button type="button" onClick={onRelease}>{RELEASE_UNCONFIRMED_LABEL}</button>}
        <p className="small" role="status">{submission?.message}</p>
      </form>
      {open && <div className="inquiry-body">
        {inquiry.recommendation !== undefined && <section><h3>Recommended answer</h3><MarkdownView text={inquiry.recommendation} /></section>}
        {inquiry.operation !== undefined && <details>
          <summary>Request details</summary>
          <section><h3>{inquiry.operation.toolName}</h3><pre>{inquiry.operation.args}</pre></section>
        </details>}
        {inquiry.objective !== undefined && <details>
          <summary>Target goal</summary><MarkdownView text={inquiry.objective} />
        </details>}
      </div>}
    </details>
  );
}
