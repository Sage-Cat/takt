import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchPrStatus } from '../infra/github/pr.js';
import { GitHubProvider } from '../infra/github/GitHubProvider.js';
import type { PrCiFailure } from '../core/workflow/system/pr-ci.js';
import { parseGitHubPullRequestTarget } from '../infra/github/pull-request-target.js';

const { response, execFile, checkGhCli } = vi.hoisted(() => ({ response: vi.fn(), execFile: vi.fn(), checkGhCli: vi.fn() }));
vi.mock('node:child_process', () => ({ execFileSync: vi.fn(), execFile }));
vi.mock('../infra/github/issue.js', () => ({ checkGhCli }));

function status(checks: unknown, overrides: Record<string, unknown> = {}) {
  return { number: 123, headRefOid: 'a'.repeat(40), state: 'OPEN', mergeable: 'MERGEABLE',
    mergeStateStatus: 'CLEAN', reviewDecision: 'APPROVED', statusCheckRollup: checks, ...overrides };
}

function check(statusValue: string, conclusion: string) {
  return { __typename: 'CheckRun', name: 'unit', status: statusValue, conclusion,
    detailsUrl: 'https://github.com/org/repo/actions/runs/1', startedAt: '2026-10-05T12:00:00Z',
    completedAt: statusValue === 'COMPLETED' ? '2026-10-05T12:01:00Z' : null };
}

describe('PR status acquisition', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    checkGhCli.mockReturnValue({ available: true });
    execFile.mockImplementation((_file, _args, _options, callback) => {
      queueMicrotask(() => {
        try { callback(null, response(_args), ''); }
        catch (error) { callback(error, '', ''); }
      });
      return { kill: vi.fn() };
    });
  });

  it.each(['github.com', 'ghe.example.test'])('keeps %s PR and Actions targets through investigation, rerun and polling', async (hostname) => {
    const target = parseGitHubPullRequestTarget(`https://${hostname}/acme/target/pull/123`);
    const runUrl = `https://${hostname}/acme/target/actions/runs/10`;
    const headSha = 'a'.repeat(40);
    let rerun = false;
    response.mockImplementation((args: string[]) => {
      if (args[0] === 'pr') return JSON.stringify(status([
        { ...check('COMPLETED', rerun ? 'SUCCESS' : 'FAILURE'), detailsUrl: runUrl + '/job/20' },
      ], { url: target.url }));
      if (args[1] === 'rerun') { rerun = true; return ''; }
      if (args.includes('--log-failed')) return 'failed job log';
      return JSON.stringify({ databaseId: 10, url: runUrl, headSha, attempt: rerun ? 2 : 1,
        status: 'completed', conclusion: rerun ? 'success' : 'failure', jobs: [{ databaseId: 20,
          name: 'unit', url: runUrl + '/job/20', status: 'completed', conclusion: 'failure' }] });
    });
    const provider = new GitHubProvider(target);
    const evidence = await provider.fetchPrCiFailure(123, headSha, '/source');
    expect(evidence).toMatchObject({ complete: true, checks: [{ jobs: [{ log: 'failed job log' }] }] });
    const accepted = await provider.rerunPrCi(evidence, '/source');
    expect(accepted).toMatchObject({ success: true });
    expect(await provider.fetchPrStatus(123, '/source', { rerun: accepted })).toMatchObject({ ci: { finished: true, passed: true } });
    for (const [, args] of execFile.mock.calls) {
      if (args[0] === 'pr') expect(args[2]).toBe(target.url);
      else expect(args.slice(-2)).toEqual(['--repo', `${hostname}/acme/target`]);
    }
  });

  it('uses the published repository for superseded Actions run acquisition', async () => {
    const target = parseGitHubPullRequestTarget('https://ghe.example.test/acme/target/pull/123');
    response.mockImplementation((args: string[]) => {
      if (args[0] === 'pr') return JSON.stringify(status([10, 11].map((id) => ({
        ...check('COMPLETED', id === 10 ? 'CANCELLED' : 'SUCCESS'), workflowName: 'CI',
        detailsUrl: `https://ghe.example.test/acme/target/actions/runs/${id}/job/${id + 10}`,
      })), { url: target.url }));
      const id = Number(args[2]);
      return JSON.stringify({ databaseId: id, url: `https://ghe.example.test/acme/target/actions/runs/${id}`,
        headSha: 'a'.repeat(40), workflowDatabaseId: 100,
        createdAt: id === 10 ? '2026-10-05T12:00:00Z' : '2026-10-05T12:01:00Z',
        status: 'completed', conclusion: id === 10 ? 'cancelled' : 'success' });
    });
    expect(await new GitHubProvider(target).fetchPrStatus(123, '/source')).toMatchObject({ ci: { passed: true } });
    for (const [, args] of execFile.mock.calls.filter(([, args]) => args[0] === 'run')) {
      expect(args.slice(-2)).toEqual(['--repo', 'ghe.example.test/acme/target']);
    }
  });

  it('keeps the published Actions repository and rejects another repository in a check reference', async () => {
    const target = parseGitHubPullRequestTarget('https://ghe.example.test/acme/target/pull/123');
    const headSha = 'a'.repeat(40);
    response.mockImplementation((args: string[]) => args[0] === 'pr'
      ? JSON.stringify(status([{ ...check('COMPLETED', 'FAILURE'),
        detailsUrl: 'https://other.example.test/acme/source/actions/runs/10/job/20' }], { url: target.url }))
      : JSON.stringify({ databaseId: 10, url: 'https://ghe.example.test/acme/target/actions/runs/10',
        headSha, attempt: 1, status: 'completed', conclusion: 'failure', jobs: [] }));
    const result = await new GitHubProvider(target).fetchPrCiFailure(123, headSha, '/source');
    expect(result).toMatchObject({ complete: false, checks: [], unavailable: [
      { reason: 'Actions run repository does not match the failed check' },
    ] });
    const runs = execFile.mock.calls.filter(([, args]) => args[0] === 'run');
    expect(runs).toHaveLength(1);
    expect(runs[0]?.[1].slice(-2)).toEqual(['--repo', 'ghe.example.test/acme/target']);
  });

  it('Get specified PR currently Head CI result mergeable status', async () => {
    response.mockReturnValue(JSON.stringify(status([check('COMPLETED', 'SUCCESS')])));
    expect(await fetchPrStatus(123, '/project')).toMatchObject({ headSha: 'a'.repeat(40),
      ci: { finished: true, passed: true }, mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN',
      reviewDecision: 'APPROVED', merged: false });
    expect(execFile.mock.calls[0]?.[1]).toEqual(expect.arrayContaining(['pr', 'view', '123']));
    expect(execFile.mock.calls[0]?.[2]).toMatchObject({ cwd: '/project' });
    expect(checkGhCli).not.toHaveBeenCalled();
  });

  it.each(['QUEUED', 'IN_PROGRESS'])('CI%s If you do not deal with the decision and success', async (running) => {
    response.mockReturnValue(JSON.stringify(status([check('COMPLETED', 'SUCCESS'), check(running, '')])));
    expect(await fetchPrStatus(123, '/project')).toMatchObject({ ci: { finished: false, passed: false } });
  });

  it.each(['FAILURE', 'CANCELLED', 'TIMED_OUT', 'ACTION_REQUIRED'])('CI That’s the conclusion%s Don’t handle success', async (conclusion) => {
    response.mockReturnValue(JSON.stringify(status([check('COMPLETED', conclusion)])));
    expect(await fetchPrStatus(123, '/project')).toMatchObject({ ci: { finished: true, passed: false } });
  });

  it('If the current statusContext is not resolved, then only the success of the HeckRun will not allow it to merge', async () => {
    response.mockReturnValue(JSON.stringify(status([check('COMPLETED', 'SUCCESS'),
      { __typename: 'StatusContext', context: 'external-ci', state: 'PENDING', targetUrl: 'https://ci.example.test/1' }])));
    expect(await fetchPrStatus(123, '/project')).toMatchObject({ ci: { finished: false, passed: false } });
  });

  it('Do not deal successfully with the old', async () => {
    response.mockReturnValue(JSON.stringify(status([
      { __typename: 'StatusContext', context: 'external-ci', state: 'FAILURE', targetUrl: 'https://ci.example.test/1' }])));
    expect(await fetchPrStatus(123, '/project')).toMatchObject({ ci: { finished: true, passed: false } });
  });

  it('Do not re-re-fetch the CI after change with the same get APl and retain old head success', async () => {
    response.mockReturnValueOnce(JSON.stringify(status([check('COMPLETED', 'SUCCESS')])))
      .mockReturnValueOnce(JSON.stringify(status([check('IN_PROGRESS', '')], { headRefOid: 'b'.repeat(40) })))
      .mockReturnValueOnce(JSON.stringify(status([check('COMPLETED', 'SUCCESS')], { headRefOid: 'b'.repeat(40) })));
    expect(await fetchPrStatus(123, '/project')).toMatchObject({ headSha: 'a'.repeat(40), ci: { passed: true } });
    expect(await fetchPrStatus(123, '/project')).toMatchObject({ headSha: 'b'.repeat(40), ci: { finished: false, passed: false } });
    expect(await fetchPrStatus(123, '/project')).toMatchObject({ headSha: 'b'.repeat(40), ci: { finished: true, passed: true } });
    expect(response).toHaveBeenCalledTimes(3);
  });

  it('Keep unconfirmed and unreviewed values', async () => {
    response.mockReturnValue(JSON.stringify(status([check('COMPLETED', 'SUCCESS')],
      { mergeable: 'UNKNOWN', mergeStateStatus: 'UNKNOWN', reviewDecision: 'CHANGES_REQUESTED' })));
    expect(await fetchPrStatus(123, '/project')).toMatchObject({ mergeable: 'UNKNOWN',
      mergeStateStatus: 'UNKNOWN', reviewDecision: 'CHANGES_REQUESTED' });
  });

  it('Do not convert external fetch failure to CI success', async () => {
    response.mockImplementationOnce(() => { throw new Error('gh failed'); });
    await expect(fetchPrStatus(123, '/project')).rejects.toThrow();
    expect(response).toHaveBeenCalled();
  });

  it('Do not deal successfully with disabled response', async () => {
    const raw = status(undefined);
    response.mockReturnValue(JSON.stringify(raw));
    await expect(fetchPrStatus(123, '/project')).rejects.toThrow();
    expect(response).toHaveBeenCalled();
  });

  it('Keep empty cliches unsolved and do not deal with success', async () => {
    response.mockReturnValue(JSON.stringify(status([])));
    expect(await fetchPrStatus(123, '/project')).toMatchObject({ ci: { finished: false, passed: false } });
  });

  it.each([
    { oldConclusion: 'cancelled', latestConclusion: 'success', latestStatus: 'completed', latestHead: 'a'.repeat(40), workflowId: 100, passed: true, finished: true, superseded: true },
    { oldConclusion: 'cancelled', latestConclusion: 'failure', latestStatus: 'completed', latestHead: 'a'.repeat(40), workflowId: 100, passed: false, finished: true, superseded: true },
    { oldConclusion: 'success', latestConclusion: 'cancelled', latestStatus: 'completed', latestHead: 'a'.repeat(40), workflowId: 100, passed: false, finished: true, superseded: true },
    { oldConclusion: 'cancelled', latestConclusion: null, latestStatus: 'in_progress', latestHead: 'a'.repeat(40), workflowId: 100, passed: false, finished: false, superseded: true },
    { oldConclusion: 'cancelled', latestConclusion: 'success', latestStatus: 'completed', latestHead: 'b'.repeat(40), workflowId: 100, passed: false, finished: true, superseded: false },
    { oldConclusion: 'cancelled', latestConclusion: 'success', latestStatus: 'completed', latestHead: 'a'.repeat(40), workflowId: 200, passed: false, finished: true, superseded: false },
  ])('Name job Same as holding workflow·HEAD Follow run Adopt only: $oldConclusion/$latestConclusion/$latestStatus/$workflowId', async ({
    oldConclusion, latestConclusion, latestStatus, latestHead, workflowId, passed, finished, superseded,
  }) => {
    const old = (job: number) => ({ ...check('COMPLETED', oldConclusion.toUpperCase()), workflowName: 'CI',
      detailsUrl: `https://github.com/org/repo/actions/runs/10/job/${job}` });
    const latest = (job: number) => ({ ...check(latestStatus === 'completed' ? 'COMPLETED' : 'IN_PROGRESS',
      latestConclusion?.toUpperCase() ?? ''),
    workflowName: 'CI', detailsUrl: `https://github.com/org/repo/actions/runs/11/job/${job}` });
    response.mockImplementation((args: string[]) => {
      if (args[0] === 'pr') return JSON.stringify(status([old(20), old(21), latest(30), latest(31)]));
      const id = Number(args[2]);
      return JSON.stringify({ databaseId: id, url: `https://github.com/org/repo/actions/runs/${id}`,
        headSha: id === 10 ? 'a'.repeat(40) : latestHead,
        workflowDatabaseId: id === 10 ? 100 : workflowId,
        createdAt: id === 10 ? '2026-10-05T12:00:00Z' : '2026-10-05T12:01:00Z',
        status: id === 10 ? 'completed' : latestStatus, conclusion: id === 10 ? oldConclusion : latestConclusion });
    });

    const result = await fetchPrStatus(123, '/project');

    expect(result.ci).toMatchObject({ finished, passed });
    expect(result.ci.checks?.map((item) => item.url)).toEqual(superseded
      ? [30, 31].map((job) => `https://github.com/org/repo/actions/runs/11/job/${job}`)
      : [20, 21, 30, 31].map((job) => `https://github.com/org/repo/actions/runs/${job < 30 ? 10 : 11}/job/${job}`));
  });

  it('Do not convert old failure to success if persistent run fails', async () => {
    response.mockImplementation((args: string[]) => {
      if (args[0] === 'pr') return JSON.stringify(status([10, 11].map((id) => ({
        ...check('COMPLETED', id === 10 ? 'CANCELLED' : 'SUCCESS'), workflowName: 'CI',
        detailsUrl: `https://github.com/org/repo/actions/runs/${id}/job/${id + 10}`,
      }))));
      throw new Error('Actions run details unavailable');
    });

    await expect(fetchPrStatus(123, '/project')).rejects.toThrow('Actions run details unavailable');
  });

  it('Do not convert old errors to success if check and run are different', async () => {
    response.mockImplementation((args: string[]) => {
      if (args[0] === 'pr') return JSON.stringify(status([10, 11].map((id) => ({
        ...check('COMPLETED', id === 10 ? 'CANCELLED' : 'SUCCESS'), workflowName: 'CI',
        detailsUrl: `https://github.com/org/repo/actions/runs/${id}/job/${id + 10}`,
      }))));
      const id = Number(args[2]);
      return JSON.stringify({ databaseId: id, url: `https://github.com/other/repo/actions/runs/${id}`,
        headSha: 'a'.repeat(40), workflowDatabaseId: 100,
        createdAt: id === 10 ? '2026-10-05T12:00:00Z' : '2026-10-05T12:01:00Z',
        status: 'completed', conclusion: id === 10 ? 'cancelled' : 'success' });
    });

    await expect(fetchPrStatus(123, '/project')).rejects.toThrow('Actions run does not match the check reference');
  });

  it('The same name will not lose a species or a reference', async () => {
    const failedUrl = 'https://github.com/org/repo/actions/runs/10/job/20';
    response.mockReturnValue(JSON.stringify(status([
      check('COMPLETED', 'SUCCESS'),
      { ...check('COMPLETED', 'FAILURE'), detailsUrl: failedUrl },
      { __typename: 'StatusContext', context: 'unit', state: 'FAILURE', targetUrl: 'https://ci.example.test/1' },
      { ...check('IN_PROGRESS', ''), name: 'lint', detailsUrl: null },
    ])));

    expect(await fetchPrStatus(123, '/project')).toMatchObject({
      ci: { finished: false, passed: false, checks: expect.arrayContaining([
        expect.objectContaining({ kind: 'CheckRun', name: 'unit', finished: true, passed: true }),
        expect.objectContaining({ kind: 'CheckRun', name: 'unit', url: failedUrl, finished: true, passed: false }),
        expect.objectContaining({ kind: 'StatusContext', name: 'unit', url: 'https://ci.example.test/1', finished: true, passed: false }),
        expect.objectContaining({ kind: 'CheckRun', name: 'lint', url: null, finished: false, passed: false }),
      ]) },
    });
    expect(execFile).toHaveBeenCalledOnce();
  });

  function failureEvidence(): Promise<unknown> {
    const provider = new GitHubProvider();
    return provider.fetchPrCiFailure(123, 'a'.repeat(40), '/project');
  }

  function installFailureResponses(checks: unknown[], runHead = 'a'.repeat(40), log = 'math.test.ts > adds\nAssertionError: expected 2 to equal 3') {
    response.mockImplementation(() => {
      const args = execFile.mock.calls.at(-1)?.[1] as string[];
      if (args[0] === 'pr') return JSON.stringify(status(checks));
      if (args.includes('--log-failed') || args.includes('--log')) return log;
      return JSON.stringify({ databaseId: 10, url: 'https://github.com/org/repo/actions/runs/10',
        headSha: runHead, attempt: 1, status: 'completed', conclusion: 'failure', jobs: [
          { databaseId: 20, name: 'unit', url: 'https://github.com/org/repo/actions/runs/10/job/20',
            status: 'completed', conclusion: 'failure', steps: [] },
        ] });
    });
  }

  it('So let’s go ahead and run this', async () => {
    installFailureResponses([{ ...check('COMPLETED', 'FAILURE'),
      detailsUrl: 'https://github.com/org/repo/actions/runs/10/job/20' }]);

    const evidence = await failureEvidence();
    expect(evidence).toMatchObject({ number: 123, headSha: 'a'.repeat(40), complete: true,
      checks: [{ name: 'unit', run: { id: 10, attempt: 1, url: 'https://github.com/org/repo/actions/runs/10' },
        jobs: [{ id: 20, url: 'https://github.com/org/repo/actions/runs/10/job/20',
          log: expect.stringMatching(/math\.test\.ts > adds[\s\S]*expected 2 to equal 3/) }] }], unavailable: [] });
  });

  it('Do not double-check the run even if there are multiple mistakes to refer to the same run', async () => {
    installFailureResponses(['unit', 'lint'].map((name) => ({ ...check('COMPLETED', 'FAILURE'), name,
      detailsUrl: 'https://github.com/org/repo/actions/runs/10' })));
    expect(await failureEvidence()).toMatchObject({ complete: true });
    const runReads = execFile.mock.calls.filter(([, args]) => args[0] === 'run' && args.includes('--json'));
    expect(runReads).toHaveLength(1);
    expect(execFile.mock.calls.filter(([, args]) => args.includes('--log-failed'))).toHaveLength(1);
  });

  it('Excluding success checks and leaving an unrecognized failure', async () => {
    installFailureResponses([
      check('COMPLETED', 'SUCCESS'),
      { ...check('COMPLETED', 'FAILURE'), name: 'lint', detailsUrl: 'https://github.com/org/repo/actions/runs/10/job/20' },
      { __typename: 'StatusContext', context: 'unit', state: 'FAILURE', targetUrl: 'https://ci.example.test/1' },
      { ...check('COMPLETED', 'FAILURE'), name: 'missing-url', detailsUrl: null },
    ], 'b'.repeat(40), 'FOREIGN_HEAD_LOG: expected 2 to equal 3');
    const evidence = await failureEvidence();
    expect(evidence).toMatchObject({ complete: false, checks: [],
      unavailable: [expect.objectContaining({ name: 'lint', reason: expect.any(String) })],
      external: [{ name: 'unit', url: 'https://ci.example.test/1' }, { name: 'missing-url', url: null }] });
    expect(JSON.stringify(evidence)).not.toContain('FOREIGN_HEAD_LOG');
    expect(execFile.mock.calls.some(([, args]) => args.includes('--log') || args.includes('--log-failed'))).toBe(false);
  });

  describe('Unlogged Error Check', () => {
    const actionsFailure = { ...check('COMPLETED', 'FAILURE'), detailsUrl: 'https://github.com/org/repo/actions/runs/10/job/20' };
    const externalStatus = { __typename: 'StatusContext', context: 'Check unresolved comments', state: 'FAILURE',
      targetUrl: 'https://github.com/org/repo/actions/runs/99' };
    const thirdParty = { ...check('COMPLETED', 'FAILURE'), name: 'third-party', detailsUrl: 'https://ci.example.test/builds/1' };

    it('If you’re not able to diagnose a failure, it’s going to be complete evidence, even if it’s mixed with an external failure check', async () => {
      installFailureResponses([actionsFailure, externalStatus, thirdParty]);

      expect(await failureEvidence()).toMatchObject({ complete: true, unavailable: [],
        checks: [{ name: 'unit', jobs: [{ id: 20, log: expect.stringContaining('expected 2 to equal 3') }] }],
        external: [{ name: 'Check unresolved comments', url: 'https://github.com/org/repo/actions/runs/99' },
          { name: 'third-party', url: 'https://ci.example.test/builds/1' }] });
    });

    it('If you have an external failure check, you have no evidence to diagnose it', async () => {
      installFailureResponses([externalStatus, thirdParty]);

      expect(await failureEvidence()).toEqual({ number: 123, headSha: 'a'.repeat(40), complete: false, checks: [],
        external: [{ name: 'Check unresolved comments', url: 'https://github.com/org/repo/actions/runs/99' },
          { name: 'third-party', url: 'https://ci.example.test/builds/1' }],
        unavailable: [{ name: 'CI', reason: expect.any(String) }] });
      expect(execFile.mock.calls.filter(([, args]) => args[0] === 'run')).toEqual([]);
    });

    it('We’re going to have to do this in a different way', async () => {
      const detailsUrl = 'https://github.com/org/repo/actions/runs/10/unknown/20';
      installFailureResponses([actionsFailure, { ...check('COMPLETED', 'FAILURE'), name: 'odd', detailsUrl }]);

      const evidence = await failureEvidence();
      expect(evidence).toMatchObject({ complete: false,
        unavailable: [{ name: 'odd', url: detailsUrl, reason: 'Unsupported Actions check URL' }] });
      expect(evidence).not.toHaveProperty('external');
    });

    it('We’re going to go through all of the URLs in our query string', async () => {
      const detailsUrl = 'https://ci.example.test/builds/1?from=/actions/runs/10';
      installFailureResponses([actionsFailure, { ...thirdParty, detailsUrl }]);

      expect(await failureEvidence()).toMatchObject({ complete: true, unavailable: [],
        external: [{ name: 'third-party', url: detailsUrl }] });
    });
  });

  describe('Expire during mail-fast', () => {
    const run = 'https://github.com/org/repo/actions/runs/10';
    const actionsCheck = (name: string, jobId: number, conclusion = 'FAILURE') => ({
      ...check('COMPLETED', conclusion), name, detailsUrl: `${run}/job/${jobId}` });
    const job = (
      databaseId: number,
      name: string,
      conclusion: string,
      steps?: unknown[],
      timestamps: { startedAt?: string | null; completedAt?: string | null } = {},
    ) => ({
      databaseId, name, url: `${run}/job/${databaseId}`, status: 'completed', conclusion,
      ...timestamps,
      ...(steps === undefined ? {} : { steps }) });
    const ranStep = [{ name: 'Run tests', status: 'completed', conclusion: 'failure', number: 1 }];
    const cancelledMidSteps = [
      { name: 'Set up job', status: 'completed', conclusion: 'success', number: 1 },
      { name: 'Run tests', status: 'completed', conclusion: 'cancelled', number: 2 },
      { name: 'Post checkout', status: 'completed', conclusion: 'skipped', number: 3 },
      { name: 'Complete job', status: 'completed', conclusion: 'success', number: 4 },
    ];
    const failFastAnnotations = [
      { path: '.github', annotation_level: 'failure', message: 'The strategy configuration was canceled because "test.unit" failed' },
      { path: '.github', annotation_level: 'failure', message: 'The operation was canceled.' },
    ];
    const concurrencyAnnotations = [
      { path: '.github', annotation_level: 'failure', message: 'Canceling since a higher priority waiting request for ci-branch exists' },
      { path: '.github', annotation_level: 'failure', message: 'The operation was canceled.' },
    ];
    const timeoutAnnotations = [
      { path: '.github', annotation_level: 'failure', message: 'The job running on runner GitHub Actions 1 has exceeded the maximum execution time of 60 minutes.' },
      { path: '.github', annotation_level: 'failure', message: 'The operation was canceled.' },
    ];

    function install(
      checks: readonly unknown[],
      jobs: readonly unknown[],
      logs: Record<number, string | Error> = {},
      runOverrides: Record<string, unknown> = {},
      annotationsByJob: Record<number, unknown[] | Error> = {},
    ) {
      response.mockImplementation(() => {
        const args = execFile.mock.calls.at(-1)?.[1] as string[];
        if (args[0] === 'pr') return JSON.stringify(status([...checks]));
        if (args[0] === 'api') {
          const match = /\/check-runs\/(\d+)\/annotations/.exec(args.find((arg) => arg.includes('/annotations')) ?? '');
          const jobAnnotations = match ? annotationsByJob[Number(match[1])] ?? [] : [];
          if (jobAnnotations instanceof Error) throw jobAnnotations;
          // `gh api --paginate --slurp` returns one array per 100-item page.
          const pages: unknown[][] = [];
          for (let index = 0; index < jobAnnotations.length; index += 100) pages.push(jobAnnotations.slice(index, index + 100));
          return JSON.stringify(args.includes('--paginate') && args.includes('--slurp') ? pages : jobAnnotations);
        }
        if (args.includes('--log-failed')) {
          const log = logs[Number(args[args.indexOf('--job') + 1])] ?? '';
          if (log instanceof Error) throw log;
          return log;
        }
        return JSON.stringify({ databaseId: 10, url: run, headSha: 'a'.repeat(40), attempt: 1,
          status: 'completed', conclusion: 'failure', ...runOverrides, jobs });
      });
    }

    it.each([
      ['Failure check is ahead', [actionsCheck('unit', 20), actionsCheck('e2e', 22, 'CANCELLED')]],
      ['Check the cancellation', [actionsCheck('e2e', 22, 'CANCELLED'), actionsCheck('unit', 20)]],
    ] as const)('fail-fast And it was erased on the way job the same run Failure job Time Series fail-fast If the annotation matches, it will not fall out of evidence (%s)', async (_label, checks) => {
      install(checks, [
        job(20, 'unit', 'failure', ranStep, { startedAt: '2026-10-05T12:00:00Z', completedAt: '2026-10-05T12:01:00Z' }),
        job(22, 'e2e', 'cancelled', cancelledMidSteps, { startedAt: '2026-10-05T12:00:00Z', completedAt: '2026-10-05T12:01:05Z' }),
      ], { 20: 'expected 2 to equal 3', 22: '' }, {}, { 22: failFastAnnotations });

      const evidence = await failureEvidence() as PrCiFailure;
      expect(evidence).toMatchObject({ complete: true, unavailable: [] });
      for (const checkEntry of evidence.checks) {
        expect(checkEntry.jobs).toEqual([
          { id: 20, name: 'unit', url: `${run}/job/20`, log: 'expected 2 to equal 3' },
          { id: 22, name: 'e2e', url: `${run}/job/22`, cancelledBySibling: true },
        ]);
        expect(checkEntry.jobs[1]).not.toHaveProperty('log');
      }
    });

    it('Even if there are over a hundred exposés, don’t miss the evidence', async () => {
      const noise = Array.from({ length: 100 }, (_, index) => ({
        path: '.github', annotation_level: 'warning', message: `Node.js 20 deprecation notice ${index}` }));
      install([actionsCheck('unit', 20), actionsCheck('e2e', 22, 'CANCELLED')], [
        job(20, 'unit', 'failure', ranStep, { startedAt: '2026-10-05T12:00:00Z', completedAt: '2026-10-05T12:01:00Z' }),
        job(22, 'e2e', 'cancelled', cancelledMidSteps, { startedAt: '2026-10-05T12:00:00Z', completedAt: '2026-10-05T12:01:05Z' }),
      ], { 20: 'expected 2 to equal 3', 22: '' }, {}, { 22: [...noise, failFastAnnotations[0]!] });

      const evidence = await failureEvidence() as PrCiFailure;
      expect(evidence).toMatchObject({ complete: true, unavailable: [] });
      expect(evidence.checks.find(({ name }) => name === 'e2e')?.jobs.find(({ id }) => id === 22))
        .toMatchObject({ id: 22, cancelledBySibling: true });
      const annotationCall = execFile.mock.calls.find(([, args]) => args.some((arg: string) => arg.includes('/annotations')));
      expect(annotationCall?.[1]).toEqual(expect.arrayContaining(['--paginate', '--slurp']));
    });

    it('If you’ve got a log of a brother’s failure and a folder-fassed statement, it’ll be complete', async () => {
      install([{ ...check('COMPLETED', 'FAILURE'), name: 'CI', detailsUrl: run }], [
        job(20, 'unit', 'failure', ranStep, { startedAt: '2026-10-05T12:00:00Z', completedAt: '2026-10-05T12:01:00Z' }),
        job(22, 'e2e', 'cancelled', cancelledMidSteps, { startedAt: '2026-10-05T12:00:00Z', completedAt: '2026-10-05T12:01:05Z' }),
      ], { 20: 'expected 2 to equal 3', 22: '' }, {}, { 22: failFastAnnotations });

      expect(await failureEvidence()).toMatchObject({ complete: true, unavailable: [],
        checks: [{ name: 'CI', jobs: [
          { id: 20, log: 'expected 2 to equal 3' },
          { id: 22, cancelledBySibling: true },
        ] }] });
    });

    it('Even if --log-mailed contains a text, it will still hold a log', async () => {
      install([actionsCheck('unit', 20), actionsCheck('e2e', 22, 'CANCELLED')], [
        job(20, 'unit', 'failure', ranStep, { startedAt: '2026-10-05T12:00:00Z', completedAt: '2026-10-05T12:01:00Z' }),
        job(22, 'e2e', 'cancelled', cancelledMidSteps, { startedAt: '2026-10-05T12:00:00Z', completedAt: '2026-10-05T12:01:05Z' }),
      ], { 20: 'expected 2 to equal 3', 22: 'The operation was canceled.' }, {}, { 22: failFastAnnotations });

      const evidence = await failureEvidence() as PrCiFailure;
      expect(evidence).toMatchObject({ complete: true, unavailable: [] });
      for (const checkEntry of evidence.checks) {
        expect(checkEntry.jobs).toEqual([
          { id: 20, name: 'unit', url: `${run}/job/20`, log: 'expected 2 to equal 3' },
          { id: 22, name: 'e2e', url: `${run}/job/22`, log: 'The operation was canceled.' },
        ]);
        expect(checkEntry.jobs[1]).not.toHaveProperty('cancelledBySibling');
      }
    });

    it.each([
      ['run In itself cancelled(concurrency Count after excluding job failed form)',
        [actionsCheck('unit', 20), actionsCheck('e2e', 22, 'CANCELLED')],
        [
          job(20, 'unit', 'failure', ranStep, { startedAt: '2026-10-05T12:01:10Z', completedAt: '2026-10-05T12:01:13Z' }),
          job(22, 'e2e', 'cancelled', cancelledMidSteps, { startedAt: '2026-10-05T12:00:00Z', completedAt: '2026-10-05T12:01:05Z' }),
        ],
        { 20: 'aggregate failed', 22: '' },
        { conclusion: 'cancelled' },
        { 22: concurrencyAnnotations }],
      ['run In itself cancelled(When the time is overlapping, external cancellation)',
        [actionsCheck('unit', 20), actionsCheck('e2e', 22, 'CANCELLED')],
        [
          job(20, 'unit', 'failure', ranStep, { startedAt: '2026-10-05T12:00:00Z', completedAt: '2026-10-05T12:01:00Z' }),
          job(22, 'e2e', 'cancelled', cancelledMidSteps, { startedAt: '2026-10-05T12:00:00Z', completedAt: '2026-10-05T12:01:05Z' }),
        ],
        { 20: 'expected 2 to equal 3', 22: '' },
        { conclusion: 'cancelled' },
        { 22: failFastAnnotations }],
      ['run failure But...job Units concurrency Canceled',
        [actionsCheck('unit', 20), actionsCheck('e2e', 22, 'CANCELLED')],
        [
          job(20, 'unit', 'failure', ranStep, { startedAt: '2026-10-05T12:00:00Z', completedAt: '2026-10-05T12:01:00Z' }),
          job(22, 'e2e', 'cancelled', cancelledMidSteps, { startedAt: '2026-10-05T12:00:00Z', completedAt: '2026-10-05T12:02:00Z' }),
        ],
        { 20: 'expected 2 to equal 3', 22: '' },
        { conclusion: 'failure' },
        { 22: concurrencyAnnotations }],
      ['run failure But it’s gone job timeout And that’s it',
        [actionsCheck('unit', 20), actionsCheck('e2e', 22, 'CANCELLED')],
        [
          job(20, 'unit', 'failure', ranStep, { startedAt: '2026-10-05T12:00:00Z', completedAt: '2026-10-05T12:01:00Z' }),
          job(22, 'e2e', 'cancelled', cancelledMidSteps, { startedAt: '2026-10-05T12:00:00Z', completedAt: '2026-10-05T13:00:00Z' }),
        ],
        { 20: 'expected 2 to equal 3', 22: '' },
        { conclusion: 'failure' },
        { 22: timeoutAnnotations }],
      ['fail-fast Shows only time overlaps without annotations',
        [actionsCheck('unit', 20), actionsCheck('e2e', 22, 'CANCELLED')],
        [
          job(20, 'unit', 'failure', ranStep, { startedAt: '2026-10-05T12:00:00Z', completedAt: '2026-10-05T12:01:00Z' }),
          job(22, 'e2e', 'cancelled', cancelledMidSteps, { startedAt: '2026-10-05T12:00:00Z', completedAt: '2026-10-05T12:01:05Z' }),
        ],
        { 20: 'expected 2 to equal 3', 22: '' },
        { conclusion: 'failure' },
        { 22: [{ path: '.github', annotation_level: 'failure', message: 'The operation was canceled.' }] }],
      ['Get annotation API failed with permission error',
        [actionsCheck('unit', 20), actionsCheck('e2e', 22, 'CANCELLED')],
        [
          job(20, 'unit', 'failure', ranStep, { startedAt: '2026-10-05T12:00:00Z', completedAt: '2026-10-05T12:01:00Z' }),
          job(22, 'e2e', 'cancelled', cancelledMidSteps, { startedAt: '2026-10-05T12:00:00Z', completedAt: '2026-10-05T12:01:05Z' }),
        ],
        { 20: 'expected 2 to equal 3', 22: '' },
        { conclusion: 'failure' },
        { 22: new Error('HTTP 403: Resource not accessible') }],
      ['Same as run failure brother job Not available',
        [actionsCheck('e2e', 22, 'CANCELLED')],
        [
          job(22, 'e2e', 'cancelled', cancelledMidSteps, { startedAt: '2026-10-05T12:00:00Z', completedAt: '2026-10-05T12:01:05Z' }),
        ],
        { 22: '' },
        { conclusion: 'failure' },
        { 22: failFastAnnotations }],
      ['Brother job Cancel before failure job It’s over',
        [actionsCheck('unit', 20), actionsCheck('e2e', 22, 'CANCELLED')],
        [
          job(20, 'unit', 'failure', ranStep, { startedAt: '2026-10-05T12:00:00Z', completedAt: '2026-10-05T12:02:00Z' }),
          job(22, 'e2e', 'cancelled', cancelledMidSteps, { startedAt: '2026-10-05T12:00:00Z', completedAt: '2026-10-05T12:01:00Z' }),
        ],
        { 20: 'expected 2 to equal 3', 22: '' },
        { conclusion: 'failure' },
        { 22: failFastAnnotations }],
      ['Brother job canceled after failure job is started',
        [actionsCheck('unit', 20), actionsCheck('e2e', 22, 'CANCELLED')],
        [
          job(20, 'unit', 'failure', ranStep, { startedAt: '2026-10-05T12:00:00Z', completedAt: '2026-10-05T12:01:00Z' }),
          job(22, 'e2e', 'cancelled', cancelledMidSteps, { startedAt: '2026-10-05T12:01:30Z', completedAt: '2026-10-05T12:02:00Z' }),
        ],
        { 20: 'expected 2 to equal 3', 22: '' },
        { conclusion: 'failure' },
        { 22: failFastAnnotations }],
      ['Clear job Your own step failure Contact Us',
        [actionsCheck('unit', 20), actionsCheck('e2e', 22, 'CANCELLED')],
        [
          job(20, 'unit', 'failure', ranStep, { startedAt: '2026-10-05T12:00:00Z', completedAt: '2026-10-05T12:01:00Z' }),
          job(22, 'e2e', 'cancelled', ranStep, { startedAt: '2026-10-05T12:00:00Z', completedAt: '2026-10-05T12:01:05Z' }),
        ],
        { 20: 'expected 2 to equal 3', 22: '' },
        { conclusion: 'failure' },
        { 22: failFastAnnotations }],
      ['Clear job The time is missing',
        [actionsCheck('unit', 20), actionsCheck('e2e', 22, 'CANCELLED')],
        [
          job(20, 'unit', 'failure', ranStep, { startedAt: '2026-10-05T12:00:00Z', completedAt: '2026-10-05T12:01:00Z' }),
          job(22, 'e2e', 'cancelled', cancelledMidSteps),
        ],
        { 20: 'expected 2 to equal 3', 22: '' },
        { conclusion: 'failure' },
        { 22: failFastAnnotations }],
      ['Brother failure job Unable to fetch log of the person whose life failed)',
        [actionsCheck('unit', 20), actionsCheck('e2e', 22, 'CANCELLED')],
        [
          job(20, 'unit', 'failure', ranStep, { startedAt: '2026-10-05T12:00:00Z', completedAt: '2026-10-05T12:01:00Z' }),
          job(22, 'e2e', 'cancelled', cancelledMidSteps, { startedAt: '2026-10-05T12:00:00Z', completedAt: '2026-10-05T12:01:05Z' }),
        ],
        { 20: '', 22: '' },
        { conclusion: 'failure' },
        { 22: failFastAnnotations }],
      ['Clear job--log-failed failed with permission error',
        [actionsCheck('unit', 20), actionsCheck('e2e', 22, 'CANCELLED')],
        [
          job(20, 'unit', 'failure', ranStep, { startedAt: '2026-10-05T12:00:00Z', completedAt: '2026-10-05T12:01:00Z' }),
          job(22, 'e2e', 'cancelled', cancelledMidSteps, { startedAt: '2026-10-05T12:00:00Z', completedAt: '2026-10-05T12:01:05Z' }),
        ],
        { 20: 'expected 2 to equal 3', 22: new Error('HTTP 403: Resource not accessible') },
        { conclusion: 'failure' },
        { 22: failFastAnnotations }],
    ] as const)('Cause Unknown / Conditions Unmatched%s)Stopping as a lack of evidence', async (_label, checks, jobs, logs, runOverrides, annotationsByJob) => {
      install([...checks], [...jobs], logs as Record<number, string | Error>, runOverrides, annotationsByJob as Record<number, unknown[] | Error>);

      const evidence = await failureEvidence() as PrCiFailure;
      expect(evidence).toMatchObject({ complete: false,
        unavailable: expect.arrayContaining([
          expect.objectContaining({ name: 'e2e', url: `${run}/job/22`, reason: expect.any(String) }),
        ]) });
      const e2eJob = evidence.checks.find(({ name }) => name === 'e2e')?.jobs.find(({ id }) => id === 22);
      expect(e2eJob).not.toHaveProperty('cancelledBySibling');
    });

    it('So we’re going to have to do that. We’re going to do that', async () => {
      const otherRun = 'https://github.com/org/repo/actions/runs/11';
      response.mockImplementation(() => {
        const args = execFile.mock.calls.at(-1)?.[1] as string[];
        if (args[0] === 'pr') {
          return JSON.stringify(status([
            actionsCheck('unit', 20),
            { ...check('COMPLETED', 'CANCELLED'), name: 'e2e', detailsUrl: `${otherRun}/job/30` },
          ]));
        }
        if (args.includes('--log-failed')) {
          return args[args.indexOf('--job') + 1] === '20' ? 'expected 2 to equal 3' : '';
        }
        if (args[2] === '10') {
          return JSON.stringify({ databaseId: 10, url: run, headSha: 'a'.repeat(40), attempt: 1,
            status: 'completed', conclusion: 'failure', jobs: [
              job(20, 'unit', 'failure', ranStep, { startedAt: '2026-10-05T12:00:00Z', completedAt: '2026-10-05T12:01:00Z' }),
            ] });
        }
        return JSON.stringify({ databaseId: 11, url: otherRun, headSha: 'a'.repeat(40), attempt: 1,
          status: 'completed', conclusion: 'failure', jobs: [{
            databaseId: 30, name: 'e2e', url: `${otherRun}/job/30`, status: 'completed', conclusion: 'cancelled',
            startedAt: '2026-10-05T12:00:00Z', completedAt: '2026-10-05T12:01:05Z', steps: cancelledMidSteps,
          }] });
      });

      const evidence = await failureEvidence() as PrCiFailure;
      expect(evidence).toMatchObject({ complete: false,
        unavailable: [{ name: 'e2e', url: `${otherRun}/job/30`, reason: expect.any(String) }] });
      expect(evidence.checks.find(({ name }) => name === 'e2e')?.jobs[0]).not.toHaveProperty('cancelledBySibling');
    });
  });

  it.each(['', 'HTTP 403: Resource not accessible by integration'])('Log Shortage%j do not convert to complete evidence or external factors', async (log) => {
    installFailureResponses([{ ...check('COMPLETED', 'FAILURE'),
      detailsUrl: 'https://github.com/org/repo/actions/runs/10/job/20' }], 'a'.repeat(40), log);
    if (log.startsWith('HTTP')) {
      const successfulResponse = response.getMockImplementation()!;
      response.mockImplementation(() => {
        const args = execFile.mock.calls.at(-1)?.[1] as string[];
        if (args.includes('--log-failed') || args.includes('--log')) throw new Error(log);
        return successfulResponse();
      });
    }
    expect(await failureEvidence()).toMatchObject({ complete: false,
      checks: [{ name: 'unit', run: { id: 10, attempt: 1 },
        jobs: [{ id: 20, url: 'https://github.com/org/repo/actions/runs/10/job/20' }] }],
      unavailable: expect.arrayContaining([expect.objectContaining({
        url: 'https://github.com/org/repo/actions/runs/10/job/20', reason: expect.any(String),
      })]) });
  });

  it('Update old error checks with new success, and keep unfinished or failed except for rerun targets', async () => {
    const provider = new GitHubProvider();
    const headSha = 'a'.repeat(40);
    const url = 'https://github.com/org/repo/actions/runs/10';
    let otherState = 'PENDING';
    response.mockImplementation(() => {
      const args = execFile.mock.calls.at(-1)?.[1] as string[];
      if (args[0] === 'pr') return JSON.stringify(status([
        { ...check('COMPLETED', 'FAILURE'), detailsUrl: url + '/job/20' },
        { __typename: 'StatusContext', context: 'deploy', state: otherState, targetUrl: 'https://ci.example.test/2' },
      ]));
      return JSON.stringify({ databaseId: 10, url, headSha, attempt: 2, status: 'completed', conclusion: 'success', jobs: [] });
    });
    const options = { rerun: { number: 123, headSha, runs: [{ id: 10, attempt: 1, url }] } };
    const pending = await provider.fetchPrStatus(123, '/project', options);
    expect(pending.ci).toMatchObject({ finished: false, passed: false,
      checks: [expect.objectContaining({ name: 'unit', finished: true, passed: true }),
        expect.objectContaining({ name: 'deploy', finished: false, passed: false })] });
    otherState = 'FAILURE';
    expect((await provider.fetchPrStatus(123, '/project', options)).ci).toMatchObject({ finished: true, passed: false });
    otherState = 'SUCCESS';
    expect((await provider.fetchPrStatus(123, '/project', options)).ci).toMatchObject({ finished: true, passed: true });
  });

  it.each([
    { workflowId: 100, latestHead: 'a'.repeat(40), latestStatus: 'completed', latestConclusion: 'success', finished: true, passed: true, oldRerunRead: false },
    { workflowId: 100, latestHead: 'a'.repeat(40), latestStatus: 'in_progress', latestConclusion: null, finished: false, passed: false, oldRerunRead: false },
    { workflowId: 200, latestHead: 'a'.repeat(40), latestStatus: 'completed', latestConclusion: 'success', finished: true, passed: false, oldRerunRead: true },
    { workflowId: 100, latestHead: 'b'.repeat(40), latestStatus: 'completed', latestConclusion: 'success', finished: true, passed: false, oldRerunRead: true },
  ])('A successor run So we’re going to ignore the replacement: $workflowId/$latestStatus', async ({
    workflowId, latestHead, latestStatus, latestConclusion, finished, passed, oldRerunRead,
  }) => {
    const headSha = 'a'.repeat(40);
    const oldUrl = 'https://github.com/org/repo/actions/runs/10';
    response.mockImplementation((args: string[]) => {
      if (args[0] === 'pr') return JSON.stringify(status([10, 11].map((id) => ({
        ...check(id === 10 || latestStatus === 'completed' ? 'COMPLETED' : 'IN_PROGRESS',
          id === 10 ? 'CANCELLED' : latestConclusion === 'success' ? 'SUCCESS' : ''),
        workflowName: 'CI', detailsUrl: `https://github.com/org/repo/actions/runs/${id}/job/${id + 10}`,
      }))));
      const id = Number(args[2]);
      if (args[4]?.includes('attempt')) return JSON.stringify({ databaseId: id, url: oldUrl,
        headSha, attempt: 2, status: 'completed', conclusion: 'failure', jobs: [] });
      return JSON.stringify({ databaseId: id, url: `https://github.com/org/repo/actions/runs/${id}`,
        headSha: id === 10 ? headSha : latestHead, workflowDatabaseId: id === 10 ? 100 : workflowId,
        createdAt: id === 10 ? '2026-10-05T12:00:00Z' : '2026-10-05T12:01:00Z',
        status: id === 10 ? 'completed' : latestStatus,
        conclusion: id === 10 ? 'failure' : latestConclusion });
    });

    const result = await fetchPrStatus(123, '/project', {
      rerun: { number: 123, headSha, runs: [{ id: 10, attempt: 1, url: oldUrl }] },
    });

    expect(result.ci).toMatchObject({ finished, passed });
    expect(execFile.mock.calls.some(([, args]) => args[0] === 'run' && args[2] === '10'
      && args[4]?.includes('attempt'))).toBe(oldRerunRead);
  });

  it.each([
    { attempt: 1, status: 'completed', conclusion: 'failure' },
    { attempt: 2, status: 'in_progress', conclusion: null },
  ])('A successor run No re-run attempt $attempt/$status Waiting for', async ({ attempt, status: runStatus, conclusion }) => {
    const headSha = 'a'.repeat(40);
    const url = 'https://github.com/org/repo/actions/runs/10';
    response.mockImplementation((args: string[]) => args[0] === 'pr'
      ? JSON.stringify(status([{ ...check('COMPLETED', 'FAILURE'), detailsUrl: `${url}/job/20` }]))
      : JSON.stringify({ databaseId: 10, url, headSha, attempt, status: runStatus, conclusion, jobs: [] }));

    const result = await fetchPrStatus(123, '/project', {
      rerun: { number: 123, headSha, runs: [{ id: 10, attempt: 1, url }] },
    });

    expect(result.ci).toMatchObject({ finished: false, passed: false });
    expect(execFile.mock.calls.filter(([, args]) => args[0] === 'run')).toHaveLength(1);
  });

  it.each(['success', 'failure'])('We’re going to replace it with a number of loops run Except for the rest%s Contact Us', async (conclusion) => {
    const headSha = 'a'.repeat(40);
    const runUrl = (id: number) => `https://github.com/org/repo/actions/runs/${id}`;
    response.mockImplementation((args: string[]) => {
      if (args[0] === 'pr') return JSON.stringify(status([
        { ...check('COMPLETED', 'CANCELLED'), workflowName: 'CI', detailsUrl: `${runUrl(10)}/job/20` },
        { ...check('COMPLETED', 'SUCCESS'), workflowName: 'CI', detailsUrl: `${runUrl(12)}/job/22` },
        { ...check('COMPLETED', 'FAILURE'), workflowName: 'Nix', detailsUrl: `${runUrl(11)}/job/21` },
      ]));
      const id = Number(args[2]);
      if (args[4]?.includes('attempt')) return JSON.stringify({ databaseId: id, url: runUrl(id),
        headSha, attempt: 2, status: 'completed', conclusion, jobs: [] });
      return JSON.stringify({ databaseId: id, url: runUrl(id), headSha, workflowDatabaseId: 100,
        createdAt: id === 10 ? '2026-10-05T12:00:00Z' : '2026-10-05T12:01:00Z',
        status: 'completed', conclusion: id === 10 ? 'cancelled' : 'success' });
    });

    const result = await fetchPrStatus(123, '/project', { rerun: { number: 123, headSha,
      runs: [10, 11].map((id) => ({ id, attempt: 1, url: runUrl(id) })) } });

    expect(result.ci).toMatchObject({ finished: true, passed: conclusion === 'success' });
    expect(execFile.mock.calls.filter(([, args]) => args[0] === 'run' && args[4]?.includes('attempt'))
      .map(([, args]) => args[2])).toEqual(['11']);
  });

  it('Do not rerun the target’s ”run” or HERAD if it’s changed', async () => {
    installFailureResponses([{ ...check('COMPLETED', 'FAILURE'),
      detailsUrl: 'https://github.com/org/repo/actions/runs/10/job/20' }]);
    const provider = new GitHubProvider();
    const evidence = await provider.fetchPrCiFailure(123, 'a'.repeat(40), '/project');
    const changed = { ...evidence, checks: evidence.checks.map((item) => ({ ...item, run: { ...item.run, attempt: 2 } })) };
    expect(await provider.rerunPrCi(changed, '/project')).toMatchObject({ success: false });
    expect(execFile.mock.calls.filter(([, args]) => args[1] === 'rerun')).toHaveLength(0);
  });

  it('After receiving, PPR HERAD change returns as a failure state holding the current HAD', async () => {
    response.mockReturnValue(JSON.stringify(status([check('COMPLETED', 'SUCCESS')], { headRefOid: 'b'.repeat(40) })));
    const result = await new GitHubProvider().fetchPrStatus(123, '/project', {
      rerun: { number: 123, headSha: 'a'.repeat(40), runs: [{ id: 10, attempt: 1 }] },
    });
    expect(result).toMatchObject({ number: 123, headSha: 'b'.repeat(40),
      ci: { finished: false, passed: false, rerunHeadChange: { reason: expect.any(String) } } });
    expect(execFile.mock.calls).toHaveLength(1);
  });

  it.each([1, 2])('Now before each re-run PR HEAD Determine (comparison)%s(Truth)', async () => {
    const headSha = 'b'.repeat(40);
    const changedHead = 'f'.repeat(40);
    for (const timing of ['run-validation', 'between-runs'] as const) {
      for (const changeHead of [false, true]) {
        execFile.mockClear();
        let currentHead = headSha;
        const trace: string[] = [];
        const ids = timing === 'between-runs' ? [10, 11] : [10];
        const evidence: PrCiFailure = { number: 123, headSha, complete: true, unavailable: [],
          checks: ids.map((id) => ({ name: 'unit', run: { id, attempt: 1, headSha,
            url: `https://github.com/org/repo/actions/runs/${id}` },
          jobs: [{ id: id + 10, name: 'unit', url: `https://github.com/org/repo/actions/runs/${id}/job/${id + 10}`,
            log: 'runner outage' }] })) };
        response.mockImplementation(() => {
          const args = execFile.mock.calls.at(-1)?.[1] as string[];
          trace.push(args.slice(0, 3).join(' '));
          if (args[0] === 'pr') return JSON.stringify({ number: 123, headRefOid: currentHead });
          if (args[1] === 'rerun') {
            if (changeHead && timing === 'between-runs') currentHead = changedHead;
            return '';
          }
          if (changeHead && timing === 'run-validation') currentHead = changedHead;
          const id = Number(args[2]);
          return JSON.stringify({ databaseId: id, url: `https://github.com/org/repo/actions/runs/${id}`,
            headSha, attempt: 1, status: 'completed', conclusion: 'failure', jobs: [] });
        });
        const result = await new GitHubProvider().rerunPrCi(evidence, '/project');
        const reruns = trace.filter((call) => call.startsWith('run rerun'));
        expect.soft({ timing, changeHead, reruns }).toEqual({ timing, changeHead,
          reruns: (changeHead ? timing === 'between-runs' ? [10] : [] : ids).map((id) => `run rerun ${id}`) });
        expect.soft(result).toMatchObject(changeHead
          ? { success: false, failed: true, headChanged: true, error: expect.stringContaining(changedHead) }
          : { success: true, failed: false });
        const expectedTrace = ids.map((id) => `run view ${id}`);
        for (const id of ids) {
          expectedTrace.push('pr view 123');
          if (changeHead && (timing === 'run-validation' || id === 11)) break;
          expectedTrace.push(`run rerun ${id}`);
        }
        expect.soft({ timing, changeHead, trace }).toEqual({ timing, changeHead, trace: expectedTrace });
      }
    }
  });

  it('Rerun object PR in conflict except HAD does not convert to state but rejects', async () => {
    response.mockReturnValue(JSON.stringify(status([check('COMPLETED', 'SUCCESS')])));
    await expect(new GitHubProvider().fetchPrStatus(123, '/project', {
      rerun: { number: 456, headSha: 'a'.repeat(40), runs: [{ id: 10, attempt: 1 }] },
    })).rejects.toThrow();
  });

  it.each(['denied', 'wrong-pr', 'invalid-head'])('Before rerunning PR Getting%s Don’t re-run', async (mode) => {
    installFailureResponses([{ ...check('COMPLETED', 'FAILURE'),
      detailsUrl: 'https://github.com/org/repo/actions/runs/10/job/20' }]);
    const provider = new GitHubProvider();
    const evidence = await provider.fetchPrCiFailure(123, 'a'.repeat(40), '/project');
    const runResponse = response.getMockImplementation()!;
    response.mockImplementation(() => {
      const args = execFile.mock.calls.at(-1)?.[1] as string[];
      if (args[0] !== 'pr') return runResponse();
      if (mode === 'denied') throw new Error('HTTP 403: PR access denied');
      return JSON.stringify({ number: mode === 'wrong-pr' ? 456 : 123,
        headRefOid: mode === 'invalid-head' ? null : evidence.headSha });
    });
    expect(await provider.rerunPrCi(evidence, '/project')).toMatchObject({ success: false, failed: true, error: expect.any(String) });
    expect(execFile.mock.calls.filter(([, args]) => args[1] === 'rerun')).toHaveLength(0);
  });

  it('If you accept part of the multiple runs, you return the total object and the failure, and do not repeat it again', async () => {
    const provider = new GitHubProvider();
    const headSha = 'a'.repeat(40);
    const evidence: PrCiFailure = { number: 123, headSha, complete: true, unavailable: [],
      checks: [10, 11].map((id) => ({ name: 'unit', run: { id, attempt: 1, headSha,
        url: `https://github.com/org/repo/actions/runs/${id}` },
        jobs: [{ id: id + 10, name: 'unit', url: `https://github.com/org/repo/actions/runs/${id}/job/${id + 10}`, log: 'runner outage' }] })) };
    response.mockImplementation(() => {
      const args = execFile.mock.calls.at(-1)?.[1] as string[];
      if (args[0] === 'pr') return JSON.stringify({ number: 123, headRefOid: headSha });
      if (args[1] === 'rerun') {
        if (args[2] === '11') throw new Error('HTTP 403: rerun denied');
        return '';
      }
      const id = Number(args[2]);
      return JSON.stringify({ databaseId: id, url: `https://github.com/org/repo/actions/runs/${id}`,
        headSha, attempt: 1, status: 'completed', conclusion: 'failure', jobs: [] });
    });
    expect(await provider.rerunPrCi(evidence, '/project')).toMatchObject({ success: false,
      runs: [{ id: 10, attempt: 1 }, { id: 11, attempt: 1 }], error: expect.any(String) });
    expect(execFile.mock.calls.filter(([, args]) => args[1] === 'rerun').map(([, args]) => args))
      .toEqual([['run', 'rerun', '10', '--failed'], ['run', 'rerun', '11', '--failed']]);
  });
});
