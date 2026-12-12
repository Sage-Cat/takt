export const goalId = '550e8400-e29b-41d4-a716-446655440000';

export function goalInput() {
  return {
    objective: 'Manage Local Goals',
    outOfScope: ['GitHub Contact Us'],
    acceptanceCriteria: ['TUI You can read the goals you registered with'],
    constraints: [],
  };
}

export function goalRecord() {
  return {
    id: goalId,
    creationOrigin: 'manager' as const,
    questionRoute: 'human' as const,
    ...goalInput(),
    mode: 'local' as const,
    status: 'created' as const,
    executionStatus: 'active' as const,
    acceptanceCriteriaVersion: 1,
    workLog: [],
    branch: 'takt/20261004T1443-goal-550e8400',
    startBranch: 'main',
    integrationBranch: 'main',
  };
}
