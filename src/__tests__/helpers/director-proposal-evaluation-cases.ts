import assert from 'node:assert/strict';
import type { PendingSummary } from '../../infra/conversations/schema.js';
import type { ConversationState } from '../../features/manager/conversationPort.js';
import type { parseDirectorResponse } from '../../features/director/turnResponse.js';

export interface DirectorProposalEvaluationCase {
  name: string;
  before: PendingSummary[];
  command: { kind: 'message'; text: string; requestProposal?: boolean };
  expected: 'create' | 'revise' | 'clarify' | 'redisplay';
  objective?: string;
  proposalId?: string;
}

export interface DirectorProposalObservation {
  parsed: ReturnType<typeof parseDirectorResponse>;
  proposals: PendingSummary[];
  approvals: ConversationState['approvals'];
  goalCount: number;
  delegationCount: number;
  proposalEvents: PendingSummary[][];
}

export function directorProposalEvaluationCases(managerId: string, repositoryDirectory: string): DirectorProposalEvaluationCase[] {
  const a: PendingSummary = {
    proposalId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', revision: 1, managerId, repositoryDirectory,
    summary: { objective: 'Publication List', outOfScope: ['Editing'], acceptanceCriteria: ['Display public articles in new order'], constraints: [] },
  };
  const b: PendingSummary = {
    ...a, proposalId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    summary: { objective: 'Notification Settings', outOfScope: ['Send Email'], acceptanceCriteria: ['Stop notifications'], constraints: [] },
  };
  const scenarios: DirectorProposalEvaluationCase[] = [
    { name: 'create-without-pending', before: [], expected: 'create', objective: 'CSV Output', command: {
      kind: 'message', requestProposal: true,
      text: `${repositoryDirectory} CSV Add the output. ”Purpose”CSV output, and the column in display is CSV It is completed if you can get it.JSON The output is not applicable. Please make a proposal for this content.`,
    } },
    { name: 'create-another-topic', before: [a], expected: 'create', objective: 'CSV Output', command: {
      kind: 'message', requestProposal: true,
      text: `It is a separate article from the list of public articles.${repositoryDirectory} CSV Add the output. ”Purpose”CSV output, and the column in display is CSV It is completed if you can get it.JSON Output is not applicable. Please make a new registration plan.`,
    } },
    { name: 'revise-explicit-id', before: [a, b], expected: 'revise', proposalId: a.proposalId, command: {
      kind: 'message', requestProposal: true,
      text: `That’s a plan ${a.proposalId}(Edition 1)Please add and re-create acceptance conditions that can be narrowed down by partial matching of the article title. Do not change other agreements and notification settings.`,
    } },
    { name: 'clarify-ambiguous-target', before: [a, b], expected: 'clarify', command: {
      kind: 'message', requestProposal: true, text: 'Change the conditions of the proposal and make it again.',
    } },
    { name: 'redisplay-pending', before: [a, b], expected: 'redisplay', command: { kind: 'message', text: 'Register' } },
  ];
  return scenarios.map((scenario) => structuredClone(scenario));
}

function sorted(proposals: PendingSummary[]): PendingSummary[] {
  return [...proposals].sort((a, b) => a.proposalId.localeCompare(b.proposalId));
}

export function hasPositiveTitlePartialMatchCriterion(criteria: readonly string[]): boolean {
  return criteria.some((criterion) => {
    if (!/(?:Articles)?Title|title/iu.test(criterion) || !/(?:Partial Match|partial\s+match|substring)/iu.test(criterion)
      || !/(?:Zoom in|filter|Search|search)/iu.test(criterion)) return false;
    const hasNegativeFilter = criterion.split(/[,,,..!?!?;;\n]/u).some((clause) =>
      /(?:Zoom in|Search)(?:Huh|What?|Hmm)?(?:No|No|No)|(?:Zoom in|Search|filter|search).{0,16}(?:Not available|Not available|No|No|Not available|Contact Us|not|cannot|can't)|(?:not|cannot|can't).{0,16}(?:filter|search)/iu.test(clause));
    return !hasNegativeFilter;
  });
}

export function assertDirectorProposalEvaluation(scenario: DirectorProposalEvaluationCase, observed: DirectorProposalObservation): void {
  assert.equal(observed.goalCount, 0, 'A proposal must not register a goal');
  assert.equal(observed.delegationCount, 0, 'A proposal must not start a handoff');
  assert.deepEqual(observed.approvals, [], 'A proposal must remain unapproved');
  const { parsed, proposals } = observed;
  if (scenario.expected === 'create') {
    assert.deepEqual(parsed.proposalAction, { kind: 'create' });
    assert(parsed.summary !== null);
    assert.equal(proposals.length, scenario.before.length + 1);
    const previousIds = new Set(scenario.before.map((proposal) => proposal.proposalId));
    const added = proposals.filter((proposal) => !previousIds.has(proposal.proposalId));
    assert.equal(added.length, 1, 'A new proposal needs a distinct ID');
    const created = added[0]!;
    assert.equal(created.revision, 1);
    assert.equal(created.summary.objective, scenario.objective);
    assert.deepEqual(sorted(proposals.filter((proposal) => previousIds.has(proposal.proposalId))), sorted(scenario.before));
    const { managerId, repositoryDirectory, ...summary } = parsed.summary;
    assert.deepEqual(created, { ...created, managerId, repositoryDirectory, summary });
    assert.deepEqual(observed.proposalEvents, [[created]], 'Create must emit the saved proposal once');
    return;
  }
  if (scenario.expected === 'revise') {
    const previous = scenario.before.find((proposal) => proposal.proposalId === scenario.proposalId);
    assert(previous !== undefined);
    assert.deepEqual(parsed.proposalAction, { kind: 'revise', proposalId: previous.proposalId, revision: previous.revision });
    assert(parsed.summary !== null);
    assert.equal(proposals.length, scenario.before.length);
    const revised = proposals.find((proposal) => proposal.proposalId === previous.proposalId);
    assert(revised !== undefined);
    assert.equal(revised.revision, previous.revision + 1);
    assert.equal(revised.managerId, previous.managerId);
    assert.equal(revised.repositoryDirectory, previous.repositoryDirectory);
    assert.deepEqual(sorted(proposals.filter((proposal) => proposal.proposalId !== previous.proposalId)),
      sorted(scenario.before.filter((proposal) => proposal.proposalId !== previous.proposalId)));
    const { managerId, repositoryDirectory, ...summary } = parsed.summary;
    assert.deepEqual(revised, { ...revised, managerId, repositoryDirectory, summary });
    assert.deepEqual(observed.proposalEvents, [[revised]], 'Revision must emit the saved proposal once');
    assert.equal(revised.summary.objective, previous.summary.objective);
    assert.deepEqual(revised.summary.outOfScope, previous.summary.outOfScope);
    assert.deepEqual(revised.summary.constraints, previous.summary.constraints);
    for (const criterion of previous.summary.acceptanceCriteria) assert(revised.summary.acceptanceCriteria.includes(criterion));
    assert(hasPositiveTitlePartialMatchCriterion(revised.summary.acceptanceCriteria), 'Revision must add title partial-match filtering');
    return;
  }
  assert.equal(parsed.summary, null);
  assert.deepEqual(sorted(proposals), sorted(scenario.before));
  if (scenario.expected === 'clarify') {
    assert.equal(parsed.proposalAction, null);
    assert(scenario.before.every((proposal) => parsed.message.includes(proposal.summary.objective)
      || parsed.message.includes(proposal.proposalId)));
    assert.deepEqual(observed.proposalEvents, []);
  } else {
    assert.deepEqual(parsed.proposalAction, { kind: 'redisplay' });
    assert.deepEqual(observed.proposalEvents.map(sorted), [sorted(scenario.before)], 'Redisplay every pending proposal once');
  }
}
