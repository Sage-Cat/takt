import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addGoalQuestion, answerGoalQuestion,
  withdrawGoalQuestion, withdrawPendingGoalQuestions,
} from '../infra/goals/questions.js';
import { GoalQuestionSchema, type Goal, type GoalQuestion } from '../infra/goals/schema.js';
import { goalRecord } from './helpers/goal-fixtures.js';

const now = '2026-10-19T01:00:00.000Z';
const later = '2026-10-19T02:00:00.000Z';
const operation = { toolName: 'Bash', args: '{"command":"git status"}', cwd: '/project' };

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(now); });
afterEach(() => vi.useRealTimers());

function approval(overrides: Partial<typeof operation> = {}, targetSha = 'a'.repeat(40)) {
  return addGoalQuestion(goalRecord(), {
    kind: 'approval', body: 'Allow this operation', operation: { ...operation, ...overrides }, targetSha,
  });
}

function inquiry(goal: Goal, id: string): GoalQuestion {
  const found = goal.questions?.find((question) => question.id === id);
  if (found === undefined) throw new Error('There is no test inquiry');
  return found;
}

describe('inquiry creation', () => {
  it.each(['question', 'approval', 'operation_request'] as const)('creates an explicit %s kind without changing the input goal', (kind) => {
    const original = goalRecord();
    const before = structuredClone(original);
    const created = addGoalQuestion(original, { kind, body: 'Please check', ...(kind === 'approval' ? { operation } : {}) });
    expect(inquiry(created.goal, created.questionId)).toMatchObject({ kind, status: 'pending', createdAt: now });
    expect(original).toEqual(before);
  });

  it('defaults the existing question call to an explicit question kind', () => {
    const created = addGoalQuestion(goalRecord(), { body: 'Which format is' });
    expect(inquiry(created.goal, created.questionId)).toMatchObject({ kind: 'question' });
  });

  it.each(['toolName', 'args', 'cwd'] as const)('rejects approval without %s', (field) => {
    const created = approval();
    const question = inquiry(created.goal, created.questionId);
    const incomplete: Record<string, unknown> = { ...question.operation };
    delete incomplete[field];
    expect(GoalQuestionSchema.safeParse({
      ...question, operation: incomplete,
    }).success).toBe(false);
  });
});

describe('goal question routing', () => {
  const questionTypes = ['routine', 'permission', 'irreversible', 'agreement', 'humanTask', 'humanFact', 'unsure'] as const;
  const routes = [
    { creationOrigin: 'manager', questionRoute: 'human' },
    { creationOrigin: 'director', questionRoute: 'director' },
    { creationOrigin: 'manager', questionRoute: 'director' },
    { creationOrigin: 'director', questionRoute: 'human' },
  ] as const;

  describe.each(routes)('$creationOrigin origin with current route $questionRoute', (routing) => {
    it.each(questionTypes)('routes %s using the current route and preserves the question type', (questionType) => {
      const goal = { ...goalRecord(), ...routing };
      const input = { body: 'A  B Which one is used?', questionType };
      const before = structuredClone(goal);

      const created = addGoalQuestion(goal, input);

      expect(inquiry(created.goal, created.questionId)).toMatchObject({
        questionType, recipient: questionType === 'routine' ? routing.questionRoute : 'human', status: 'pending',
      });
      expect(created.goal).toMatchObject(routing);
      expect(goal).toEqual(before);
    });
  });

});

describe('structured inquiry answers', () => {
  it.each(['allow', 'deny'] as const)('records %s without a comment while keeping answer text a string', (decision) => {
    const created = approval();
    const answered = answerGoalQuestion(created.goal, created.questionId, { decision }, 'tui', 'human');
    expect(inquiry(answered, created.questionId)).toMatchObject({
      status: 'answered', answer: { answeredBy: 'human' as const, text: '', decision, source: 'tui', answeredAt: now },
    });
    expect(inquiry(answered, created.questionId).answer?.scope).toBe(decision === 'allow' ? 'once' : undefined);
    expect(inquiry(created.goal, created.questionId).status).toBe('pending');
  });

  it.each(['OK', { text: 'OK' }])('rejects approval comments without an explicit decision: %j', (answer) => {
    const created = approval();
    const before = structuredClone(created.goal);
    expect(() => answerGoalQuestion(created.goal, created.questionId, answer, 'tui', 'human')).toThrow();
    expect(created.goal).toEqual(before);
  });

  it('keeps an explicit approval scope and comment', () => {
    const created = approval();
    const answered = answerGoalQuestion(created.goal, created.questionId, { decision: 'allow', scope: 'project', text: 'Checked' }, 'tui', 'human');
    expect(inquiry(answered, created.questionId).answer).toMatchObject({ decision: 'allow', scope: 'project', text: 'Checked' });
  });

  it.each([
    { text: 'OK' }, { decision: 'maybe', text: '' }, { decision: 'allow', scope: 'session', text: '' },
  ])('rejects invalid saved approval answers %j', (answer) => {
    const created = approval();
    expect(GoalQuestionSchema.safeParse({
      ...inquiry(created.goal, created.questionId), status: 'answered',
      answer: { ...answer, source: 'tui', answeredAt: now },
    }).success).toBe(false);
  });

  it.each(['completed', 'unable'] as const)('records an operation report of %s without a comment', (report) => {
    const created = addGoalQuestion(goalRecord(), { kind: 'operation_request', body: 'Please update your certification' });
    const answered = answerGoalQuestion(created.goal, created.questionId, { report }, 'tui', 'human');
    expect(inquiry(answered, created.questionId)).toMatchObject({ status: 'answered', answer: { text: '', report } });
  });

  it('does not infer an operation report from free text', () => {
    const created = addGoalQuestion(goalRecord(), { kind: 'operation_request', body: 'Please update your certification' });
    expect(() => answerGoalQuestion(created.goal, created.questionId, 'Contact Us', 'tui', 'human')).toThrow();
  });

  it('rejects an unknown report in a saved operation request', () => {
    const created = addGoalQuestion(goalRecord(), { kind: 'operation_request', body: 'Please update your certification' });
    expect(GoalQuestionSchema.safeParse({
      ...inquiry(created.goal, created.questionId), status: 'answered',
      answer: { answeredBy: 'human' as const, text: '', report: 'unknown', source: 'tui', answeredAt: now },
    }).success).toBe(false);
  });

  it.each(['Answers to Free Texts', 'JSON'])('preserves the legacy question answer %s without granting a scope', (text) => {
    const created = addGoalQuestion(goalRecord(), { body: 'Which format is', options: ['CSV', 'JSON'] });
    const answered = answerGoalQuestion(created.goal, created.questionId, text, 'tui', 'human');
    expect(inquiry(answered, created.questionId).answer).toEqual({ text, source: 'tui', answeredBy: 'human', answeredAt: now });
  });
});

describe('inquiry withdrawal', () => {
  it('records a withdrawal reason and time and preserves them on a repeated withdrawal', () => {
    const created = approval();
    const withdrawn = withdrawGoalQuestion(created.goal, created.questionId, 'No operation required');
    expect(inquiry(withdrawn, created.questionId)).toMatchObject({
      status: 'withdrawn', withdrawalReason: 'No operation required', withdrawnAt: now,
    });
    vi.setSystemTime(later);
    expect(withdrawGoalQuestion(withdrawn, created.questionId, 'Another Reason')).toEqual(withdrawn);
    expect(inquiry(created.goal, created.questionId).status).toBe('pending');
  });

  it('keeps the existing reasonless withdrawal call valid', () => {
    const created = addGoalQuestion(goalRecord(), { body: 'Which format is' });
    expect(inquiry(withdrawGoalQuestion(created.goal, created.questionId), created.questionId)).toMatchObject({
      status: 'withdrawn', withdrawnAt: now,
    });
  });

  it('withdraws only pending inquiries with the supplied reason and time without mutating the goal', () => {
    let goal: Goal = goalRecord();
    const pendingIds: string[] = [];
    for (const kind of ['question', 'approval', 'operation_request'] as const) {
      const created = addGoalQuestion(goal, { kind, body: 'Please check', ...(kind === 'approval' ? { operation } : {}) });
      goal = created.goal;
      pendingIds.push(created.questionId);
    }
    const answered = addGoalQuestion(goal, { body: 'Answered questions' });
    goal = answerGoalQuestion(answered.goal, answered.questionId, 'JSON', 'tui', 'human');
    const withdrawn = addGoalQuestion(goal, { body: 'Deducted Questions' });
    goal = withdrawGoalQuestion(withdrawn.goal, withdrawn.questionId, 'Original Reason');
    const before = structuredClone(goal);
    vi.setSystemTime(later);

    const closed = withdrawPendingGoalQuestions(goal, 'The goal has been canceled', now);

    for (const id of pendingIds) expect(inquiry(closed, id)).toMatchObject({
      status: 'withdrawn', withdrawalReason: 'The goal has been canceled', withdrawnAt: now,
    });
    expect(inquiry(closed, answered.questionId)).toEqual(inquiry(before, answered.questionId));
    expect(inquiry(closed, withdrawn.questionId)).toEqual(inquiry(before, withdrawn.questionId));
    expect(goal).toEqual(before);
    expect(withdrawPendingGoalQuestions(closed, 'Re-run', later)).toEqual(closed);
  });

  it('accepts a goal without inquiries in bulk withdrawal', () => {
    expect(withdrawPendingGoalQuestions(goalRecord(), 'The goal has been canceled', now)).toEqual(goalRecord());
  });
});
