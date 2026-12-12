import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultSystemStepServices } from '../infra/workflow/system/DefaultSystemStepServices.js';
import type { WorkflowEffect, WorkflowSystemInput } from '../core/models/types.js';
import type { PrCiFailure } from '../core/workflow/system/pr-ci.js';
import { PrStatusTimeoutError, type PrStatus } from '../core/workflow/system/pr-execution-context.js';
import { normalizeWorkflowConfig } from '../infra/config/loaders/workflowParser.js';
import { createInitialState } from '../core/workflow/engine/state-manager.js';
import { buildRunPaths } from '../core/workflow/run/run-paths.js';

const ghCommand = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:child_process')>();
  const { promisify } = await import('node:util');
  const execFile = (file: string, ...args: unknown[]) =>
    file === 'gh' ? ghCommand(file, ...args) : Reflect.apply(original.execFile, undefined, [file, ...args]);
  Object.defineProperty(execFile, promisify.custom, { value: Reflect.get(original.execFile, promisify.custom) });
  return { ...original, execFile };
});

let failFirstEvidenceWrite = false;
vi.mock('node:fs/promises', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:fs/promises')>();
  return { ...original, writeFile: async (...args: Parameters<typeof original.writeFile>) => {
    if (failFirstEvidenceWrite && typeof args[0] === 'string' && args[0].includes('job-')) {
      failFirstEvidenceWrite = false;
      await original.writeFile(args[0], String(args[1]).slice(0, 8), args[2]);
      throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
    }
    return original.writeFile(...args);
  } };
});

describe('PR status system input target ownership', () => {
  const fetchPrStatus = vi.fn();
  const findExistingPr = vi.fn();
  const headSha = 'a'.repeat(40);
  const changedHeadSha = 'b'.repeat(40);
  beforeEach(() => {
    vi.resetAllMocks();
    findExistingPr.mockReturnValue({ number: 999, url: 'https://github.com/org/repo/pull/999' });
    fetchPrStatus.mockResolvedValue({ number: 123, headSha: 'a'.repeat(40), ci: { finished: false, passed: false },
      mergeable: 'UNKNOWN', mergeStateStatus: 'UNKNOWN', reviewDecision: 'REVIEW_REQUIRED', merged: false });
  });

  function services(withContext: boolean) {
    const gitProvider = {
      checkCliStatus: () => ({ available: true as const }),
      fetchIssue: vi.fn(), createIssue: vi.fn(), closeIssue: vi.fn(), fetchPrReviewComments: vi.fn(),
      listOpenIssues: vi.fn(), listOpenPrs: vi.fn(), findExistingPr, commentOnPr: vi.fn(), closePr: vi.fn(), mergePr: vi.fn(),
      fetchPrStatus,
    };
    return createDefaultSystemStepServices({ cwd: '/clone', projectCwd: '/project', task: 'Review PR 123', gitProvider,
      ...(withContext ? { prExecutionContext: { prNumber: 123, headBranch: 'feature/pr', baseBranch: 'main',
        headSha: 'a'.repeat(40), headRepositoryUrl: 'https://github.com/author/repo.git',
        headRepositoryPushUrls: ['https://github.com/author/repo.git'] } } : {}),
    });
  }

  function resolve(service: ReturnType<typeof services>) {
    return Reflect.apply(service.resolveSystemInput, service, [{ type: 'pr_status', source: 'current_pr', as: 'status' }]);
  }

  it('Do not get a PR number for runcontext in the original repository and replace it with another PR for banch', async () => {
    expect(await resolve(services(true))).toMatchObject({ number: 123, ci: { finished: false, passed: false } });
    expect(fetchPrStatus).toHaveBeenCalledWith(123, '/project', { signal: undefined });
    expect(findExistingPr).not.toHaveBeenCalled();
  });

  it('Use the same service to return the latest state from the new heid CI running to the success', async () => {
    const service = services(true);
    const headSha = 'b'.repeat(40);
    fetchPrStatus.mockResolvedValueOnce({ number: 123, headSha, ci: { finished: false, passed: false } })
      .mockResolvedValueOnce({ number: 123, headSha, ci: { finished: true, passed: true } });
    expect(await resolve(service)).toMatchObject({ headSha, ci: { finished: false, passed: false } });
    expect(await resolve(service)).toMatchObject({ headSha, ci: { finished: true, passed: true } });
    expect(fetchPrStatus).toHaveBeenCalledTimes(2);
  });

  it('Do not complete it with a closed PR search or success value if there is no PR context', () => {
    expect(() => resolve(services(false))).toThrow();
    expect(fetchPrStatus).not.toHaveBeenCalled();
    expect(findExistingPr).not.toHaveBeenCalled();
  });

  it('Do not convert get exception to CI success', async () => {
    fetchPrStatus.mockRejectedValue(new Error('status unavailable'));
    await expect(resolve(services(true))).rejects.toThrow();
    expect(fetchPrStatus).toHaveBeenCalledWith(123, '/project', { signal: undefined });
  });

  it('Passing creation date and signar to theProvier', async () => {
    const service = services(true);
    const prStatusFetchOptions = { timeoutMs: 100, signal: new AbortController().signal };
    await service.resolveSystemInput({ type: 'pr_status', source: 'current_pr', as: 'status' }, undefined, 'wait', {
      cache: new Map(), resolvedBindings: new Map(), prStatusFetchOptions,
    });
    expect(fetchPrStatus).toHaveBeenCalledWith(123, '/project', prStatusFetchOptions);
  });

  function resolveCacciaStatus() {
    const config = normalizeWorkflowConfig({ name: 'check', initial_step: 'wait', steps: [
      { name: 'wait', mode: 'system', rules: [{ condition: 'when(true)', next: 'COMPLETE' }] },
    ] }, '/project');
    const state = createInitialState(config, { provider: 'mock', projectCwd: '/project' });
    state.effectResults.set('caccia', { caccia: { headSha, outcome: 'skipped', skipReason: 'no_review_threads' } });
    return services(true).resolveSystemInput({
      type: 'pr_status', source: 'current_pr', as: 'status', recheck_caccia_from: 'caccia',
    }, state, 'wait', {
      cache: new Map(), resolvedBindings: new Map(),
      prStatusFetchOptions: { timeoutMs: 1000, signal: new AbortController().signal },
    });
  }

  const passedStatus: PrStatus = { number: 123, headSha, ci: { finished: true, passed: true },
    mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', reviewDecision: 'APPROVED', merged: false };

  function replyToGh(args: string[], output: unknown) {
    ghCommand.mockImplementationOnce((_file, actualArgs, _options, callback) => {
      expect(actualArgs.slice(0, args.length)).toEqual(args);
      callback(null, JSON.stringify(output));
    });
  }

  function replyWithChangedReviewHead() {
    replyToGh(['pr', 'view', '123'], { url: 'https://github.com/org/repo/pull/123', headRefOid: headSha });
    replyToGh(['api', 'graphql'], { data: { repository: { pullRequest: { headRefOid: changedHeadSha,
      reviewThreads: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } },
    } } } });
  }

  it('When head changes while fetching thread, return a new head Cylinder state', async () => {
    const refreshedStatus = { ...passedStatus, headSha: changedHeadSha, ci: { finished: false, passed: false } };
    fetchPrStatus.mockResolvedValueOnce(passedStatus).mockResolvedValueOnce(refreshedStatus);
    replyWithChangedReviewHead();

    await expect(resolveCacciaStatus()).resolves.toMatchObject({ ...refreshedStatus, hasLateCodeRabbitReviewThreads: false });
    expect(fetchPrStatus).toHaveBeenCalledTimes(2);
    expect(fetchPrStatus.mock.calls[1]?.[2]).toMatchObject({ signal: fetchPrStatus.mock.calls[0]?.[2].signal });
    expect(fetchPrStatus.mock.calls[1]?.[2].timeoutMs).toBeGreaterThan(0);
    expect(fetchPrStatus.mock.calls[1]?.[2].timeoutMs).toBeLessThanOrEqual(1000);
  });

  it('If you want to make sure that the old heads are in position for the thread check, retry the cliche while the old head is in state PR', async () => {
    fetchPrStatus.mockResolvedValue(passedStatus);
    replyWithChangedReviewHead();

    await expect(resolveCacciaStatus()).rejects.toBeInstanceOf(PrStatusTimeoutError);
    expect(fetchPrStatus).toHaveBeenCalledTimes(2);
  });

  it('Retry the CLI wait when thread inspection expires', async () => {
    fetchPrStatus.mockResolvedValue(passedStatus);
    ghCommand.mockImplementationOnce((_file, _args, _options, callback) => {
      callback(Object.assign(new Error('gh timed out'), { killed: true, signal: 'SIGKILL' }), '');
    });

    await expect(resolveCacciaStatus()).rejects.toBeInstanceOf(PrStatusTimeoutError);
    expect(fetchPrStatus).toHaveBeenCalledOnce();
  });
});

describe('CI failure system input and rerun effect', () => {
  let runDirectory: string;
  beforeEach(() => { runDirectory = mkdtempSync(join(tmpdir(), 'takt-ci-status-')); });
  afterEach(() => { rmSync(runDirectory, { recursive: true, force: true }); });
  const headSha = 'b'.repeat(40);
  const failure = (): PrCiFailure => ({ number: 123, headSha, complete: true, checks: [
    { name: 'unit', run: { id: 10, attempt: 1, headSha, url: 'https://github.com/org/repo/actions/runs/10' },
      jobs: [{ id: 20, name: 'unit', url: 'https://github.com/org/repo/actions/runs/10/job/20',
        log: 'math.test.ts > adds\nexpected 2 to equal 3' }] },
  ], unavailable: [] });
  const input: WorkflowSystemInput = { type: 'pr_ci_failure', source: 'current_pr', as: 'failure',
    head_sha: '{context:wait_ci.status.headSha}' };
  const effect: WorkflowEffect = { type: 'rerun_ci', pr: 123,
    failure: '{context:collect_ci_failure.failure}' };

  function fixture(supported = true, runRootAbs?: string, cloneCwd = join(runDirectory, 'clone')) {
    mkdirSync(cloneCwd, { recursive: true });
    const fetchPrStatus = vi.fn(async () => ({ number: 123, headSha, ci: { finished: true, passed: false },
      mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', reviewDecision: 'APPROVED', merged: false }));
    const fetchPrCiFailure = vi.fn(async () => failure());
    const rerunPrCi = vi.fn(async () => ({ success: true, failed: false, number: 123, headSha,
      runs: [{ id: 10, attempt: 1 }] }));
    const gitProvider = { checkCliStatus: vi.fn(), fetchIssue: vi.fn(), createIssue: vi.fn(), closeIssue: vi.fn(),
      fetchPrReviewComments: vi.fn(), listOpenIssues: vi.fn(), listOpenPrs: vi.fn(), findExistingPr: vi.fn(),
      commentOnPr: vi.fn(), closePr: vi.fn(), mergePr: vi.fn(),
      fetchPrStatus, ...(supported ? { fetchPrCiFailure, rerunPrCi } : {}),
    };
    const service = createDefaultSystemStepServices({ cwd: cloneCwd, projectCwd: '/project', task: 'Review PR', gitProvider,
      runPaths: { ...buildRunPaths(runDirectory, 'run'),
        ...(runRootAbs === undefined ? {} : { runRootAbs }) },
      prExecutionContext: { prNumber: 123, headBranch: 'feature/pr', baseBranch: 'main', headSha: 'a'.repeat(40),
        headRepositoryUrl: '/remote', headRepositoryPushUrls: ['/remote'] },
    });
    const config = normalizeWorkflowConfig({ name: 'ci-recovery', initial_step: 'wait_ci', steps: [
      { name: 'wait_ci', mode: 'system', rules: [{ condition: 'when(true)', next: 'COMPLETE' }] },
    ] }, '/project');
    const state = createInitialState(config, { provider: 'mock', projectCwd: '/project' });
    state.systemContexts.set('wait_ci', { status: { number: 123, headSha, ci: { finished: true, passed: false } } });
    state.systemContexts.set('collect_ci_failure', { failure: failure() });
    state.structuredOutputs.set('investigate_ci', { verdict: 'external', summary: 'Runner outage confirmed' });
    return { service, state, fetchPrStatus, fetchPrCiFailure, rerunPrCi };
  }

  it('We’re going to have to do this in our browser. We’re going to do this in our browser', async () => {
    const h = fixture();
    const statusInput: WorkflowSystemInput = { type: 'pr_status', source: 'current_pr', as: 'status',
      rerun_from: '{effect:rerun_ci.rerun_ci.rerun}' };
    expect(await h.service.resolveSystemInput(statusInput, h.state)).toMatchObject({ rerunHeadChanged: false, rerunHeadChangeReason: '' });
    expect(h.fetchPrStatus).toHaveBeenLastCalledWith(123, '/project', { signal: undefined });
    const rerun = { number: 123, headSha, runs: [{ id: 10, attempt: 1 }] };
    h.state.effectResults.set('rerun_ci', { rerun_ci: { success: true, rerun } });
    await h.service.resolveSystemInput(statusInput, h.state);
    expect(h.fetchPrStatus).toHaveBeenLastCalledWith(123, '/project', { signal: undefined, rerun });
  });

  it('We’re going to get the current state', async () => {
    const h = fixture();
    h.state.effectResults.set('rerun_ci', { rerun_ci: { success: false, failed: true, headChanged: true } });
    const statusInput: WorkflowSystemInput = { type: 'pr_status', source: 'current_pr', as: 'status',
      rerun_from: '{effect:rerun_ci.rerun_ci.rerun}' };

    expect(await h.service.resolveSystemInput(statusInput, h.state)).toMatchObject({ number: 123, headSha });
    expect(h.fetchPrStatus).toHaveBeenCalledWith(123, '/project', { signal: undefined });
  });

  it('If the reference information for stop comment does not copy the full log sentence, rerun error will be passed to the investigation', async () => {
    const h = fixture();
    h.state.stepIterations.set('rerun_ci', 1);
    h.state.effectResults.set('rerun_ci', { rerun_ci: { success: false, error: 'HTTP 403: rerun denied' } });
    const result = await h.service.resolveSystemInput(input, h.state);
    expect(result).toMatchObject({ checks: failure().checks, rerunCount: 1, recoveryError: 'HTTP 403: rerun denied' });
    const details = JSON.parse((result as { details: string }).details);
    expect(details).toMatchObject({ checks: [{ name: 'unit', jobs: [{ id: 20, url: expect.any(String) }] }],
      recoveryError: 'HTTP 403: rerun denied' });
    expect(Object.hasOwn(details.checks[0].jobs[0], 'log')).toBe(false);
  });

  it('We’re going to go through all of the links in the list', async () => {
    const h = fixture();
    const first = await h.service.resolveSystemInput(input, h.state) as { promptEvidence: string };
    const indexPath = /^Evidence index: (.+)$/m.exec(first.promptEvidence)?.[1];
    expect(indexPath).toBeDefined();
    const index = JSON.parse(readFileSync(indexPath!, 'utf8')) as {
      checks: Array<{ jobs: Array<{ logPath: string }> }>;
    };
    expect(readFileSync(index.checks[0]!.jobs[0]!.logPath, 'utf8')).toContain('math.test.ts > adds');
    const restored = JSON.parse(JSON.stringify(first)) as { promptEvidence: string };
    expect(readFileSync(/^Evidence index: (.+)$/m.exec(restored.promptEvidence)![1]!, 'utf8')).toBe(
      readFileSync(indexPath!, 'utf8'));

    const resumed = await fixture().service.resolveSystemInput(input, h.state) as { promptEvidence: string };
    expect(/^Evidence index: (.+)$/m.exec(resumed.promptEvidence)?.[1]).toBe(indexPath);
    expect(readdirSync(join(runDirectory, '.takt', 'runs', 'run', 'ci-evidence'))
      .filter((name) => name.endsWith('.log'))).toHaveLength(1);
  });

  it('Protect the view of the Nessified Workspace with the original Git Repository', async () => {
    const projectRoot = join(runDirectory, 'project');
    const cloneRoot = join(runDirectory, 'clone');
    mkdirSync(projectRoot);
    mkdirSync(cloneRoot);
    for (const root of [projectRoot, cloneRoot]) execFileSync('git', ['init', '-q'], { cwd: root });
    const runRootAbs = join(projectRoot, '.takt', 'runs', 'run');
    const cloneCwd = join(cloneRoot, 'nested [draft]');
    const h = fixture(true, runRootAbs, cloneCwd);

    const result = await h.service.resolveSystemInput(input, h.state) as { complete: boolean; promptEvidence: string };
    expect(result.complete).toBe(true);
    const canonicalDirectory = join(runRootAbs, 'ci-evidence');
    const viewDirectory = join(cloneCwd, '.takt', 'runs', 'run', 'ci-evidence');
    for (const directory of [canonicalDirectory, viewDirectory]) {
      expect(readdirSync(directory).filter((name) => name.endsWith('.json') || name.endsWith('.log'))).toHaveLength(2);
    }
    expect(result.promptEvidence).toContain(viewDirectory);
    for (const [root, directory] of [[projectRoot, canonicalDirectory], [cloneRoot, viewDirectory]] as const) {
      execFileSync('git', ['add', '-A'], { cwd: root });
      const staged = execFileSync('git', ['diff', '--cached', '--name-only', '-z'], { cwd: root, encoding: 'utf8' })
        .split('\0').filter(Boolean);
      const evidencePrefix = `${relative(root, directory).split(sep).join('/')}/`;
      expect(staged.filter((file) => file.startsWith(evidencePrefix))).toEqual([]);
    }
  });

  it.each(['canonical', 'view'] as const)('%s Git ignore Do not leave the text of evidence to both destinations if it is placed', async (rejected) => {
    const projectRoot = join(runDirectory, 'project');
    const cloneRoot = join(runDirectory, 'clone');
    mkdirSync(projectRoot);
    mkdirSync(cloneRoot);
    for (const root of [projectRoot, cloneRoot]) execFileSync('git', ['init', '-q'], { cwd: root });
    const runRootAbs = join(projectRoot, '.takt', 'runs', 'run');
    const rejectedRoot = rejected === 'canonical' ? projectRoot : cloneRoot;
    writeFileSync(join(rejectedRoot, '.gitignore'), [
      '!/.takt/', '!/.takt/runs/', '!/.takt/runs/run/', '!/.takt/runs/run/ci-evidence/', '',
    ].join('\n'));
    const h = fixture(true, runRootAbs);

    const result = await h.service.resolveSystemInput(input, h.state);
    expect(result).toMatchObject({ complete: false,
      unavailable: expect.arrayContaining([expect.objectContaining({ name: 'CI evidence storage' })]) });
    const canonicalDirectory = join(runRootAbs, 'ci-evidence');
    const viewDirectory = join(cloneRoot, '.takt', 'runs', 'run', 'ci-evidence');
    for (const directory of [canonicalDirectory, viewDirectory]) {
      expect(readdirSync(directory)).toEqual([]);
    }
  });

  it('If you’re writing a job log, you can try again in the same run instead of publishing an incomplete final file', async () => {
    const h = fixture();
    failFirstEvidenceWrite = true;
    try {
      const first = await h.service.resolveSystemInput(input, h.state);
      expect(first).toMatchObject({ complete: false,
        unavailable: expect.arrayContaining([expect.objectContaining({ name: 'CI evidence storage' })]) });
      const canonicalDirectory = join(runDirectory, '.takt', 'runs', 'run', 'ci-evidence');
      expect(readdirSync(canonicalDirectory)).toEqual([]);
    } finally {
      failFirstEvidenceWrite = false;
    }
    const resumed = await h.service.resolveSystemInput(input, h.state) as { complete: boolean; promptEvidence: string };
    expect(resumed.complete).toBe(true);
    const manifestPath = /^Evidence index: (.+)$/m.exec(resumed.promptEvidence)![1]!;
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      checks: Array<{ jobs: Array<{ logPath: string }> }>;
    };
    expect(readFileSync(manifest.checks[0]!.jobs[0]!.logPath, 'utf8')).toBe(failure().checks[0]!.jobs[0]!.log);
  });

  it('If index cannot be saved, rerun as incomplete evidence', async () => {
    const blocked = join(runDirectory, 'blocked');
    writeFileSync(blocked, 'file');
    const h = fixture(true, blocked);
    const result = await h.service.resolveSystemInput(input, h.state);
    expect(result).toMatchObject({ complete: false,
      unavailable: expect.arrayContaining([expect.objectContaining({ name: 'CI evidence storage' })]) });
    h.state.systemContexts.set('collect_ci_failure', { failure: result });
    expect(await h.service.executeEffect(effect, { type: 'rerun_ci', pr: 123, failure: result }, h.state))
      .toMatchObject({ success: false });
    expect(h.rerunPrCi).not.toHaveBeenCalled();
  });

  it('If you do not create a close-side view, refuse to rerun before saving to the original text', async () => {
    const h = fixture();
    writeFileSync(join(runDirectory, 'clone', '.takt'), 'blocked');
    const result = await h.service.resolveSystemInput(input, h.state);
    expect(result).toMatchObject({ complete: false,
      unavailable: expect.arrayContaining([expect.objectContaining({ name: 'CI evidence storage' })]) });
    expect(readdirSync(join(runDirectory, '.takt', 'runs', 'run', 'ci-evidence'))
      .filter((name) => name.endsWith('.log'))).toHaveLength(0);
    h.state.systemContexts.set('collect_ci_failure', { failure: result });
    expect(await h.service.executeEffect(effect, { type: 'rerun_ci', pr: 123, failure: result }, h.state))
      .toMatchObject({ success: false });
    expect(h.rerunPrCi).not.toHaveBeenCalled();
  });

  it('We’re going to have to go through all of these', async () => {
    const h = fixture();
    const first = await h.service.resolveSystemInput(input, h.state) as { promptEvidence: string };
    const indexPath = /^Evidence index: (.+)$/m.exec(first.promptEvidence)![1]!;
    const index = JSON.parse(readFileSync(indexPath, 'utf8')) as {
      checks: Array<{ jobs: Array<{ logPath: string }> }>;
    };
    const viewLog = index.checks[0]!.jobs[0]!.logPath;
    const canonicalDirectory = join(runDirectory, '.takt', 'runs', 'run', 'ci-evidence');
    const canonicalLog = join(canonicalDirectory,
      readdirSync(canonicalDirectory).find((name) => name.endsWith('.log'))!);
    unlinkSync(viewLog);
    symlinkSync(canonicalLog, viewLog, 'file');

    const result = await h.service.resolveSystemInput(input, h.state);
    expect(result).toMatchObject({ complete: false,
      unavailable: expect.arrayContaining([expect.objectContaining({ name: 'CI evidence storage' })]) });
  });

  it('We’re going to go through all of the errors that we’ve got, and we’re going to go through them', async () => {
    const h = fixture();
    h.fetchPrCiFailure.mockResolvedValue({ ...failure(), checks: [{ ...failure().checks[0]!,
      jobs: [{ id: 20, name: 'unit', url: 'https://github.com/org/repo/actions/runs/10/job/20', log: '' }] }] });
    const result = await h.service.resolveSystemInput(input, h.state) as {
      complete: boolean; promptEvidence: string;
    };
    expect(result.complete).toBe(false);
    const indexPath = /^Evidence index: (.+)$/m.exec(result.promptEvidence)?.[1];
    const index = JSON.parse(readFileSync(indexPath!, 'utf8')) as {
      unavailable: Array<{ reason: string }>; checks: Array<{ jobs: Array<{ logPath: string | null }> }>;
    };
    expect(index.unavailable).toHaveLength(1);
    expect(index.checks[0]!.jobs[0]!.logPath).toBeNull();
  });

  describe('Evidence that contains brother cancellation and external failure checks', () => {
    const run = failure().checks[0]!.run;
    const cancelledBySiblingJob = { id: 22, name: 'e2e', url: `${run.url}/job/22`, cancelledBySibling: true };
    const external = [{ name: 'third-party', url: 'https://ci.example.test/builds/1' }];
    const mixedWithFailFast = (): PrCiFailure => ({ ...failure(),
      checks: [...failure().checks, { name: 'e2e', run, jobs: [cancelledBySiblingJob] }] });

    it('Pass external failure checks separated from information for index investigations and stop comment', async () => {
      const h = fixture();
      h.fetchPrCiFailure.mockResolvedValue({ ...failure(), external });

      const result = await h.service.resolveSystemInput(input, h.state) as PrCiFailure & {
        promptEvidence: string; details: string;
      };
      expect(result).toMatchObject({ complete: true, unavailable: [], external });
      const [summary, ...notes] = result.promptEvidence.split('\n').slice(0, -1);
      for (const count of ['complete=true', 'unique job logs=1', 'external checks=1', 'unavailable=0']) {
        expect(summary).toContain(count);
      }
      // The index marks these with `external`; the prompt must say what the field means.
      expect(notes.some((note) => note.includes('external'))).toBe(true);
      const index = JSON.parse(readFileSync(/^Evidence index: (.+)$/m.exec(result.promptEvidence)![1]!, 'utf8')) as {
        complete: boolean; external: typeof external; unavailable: unknown[];
      };
      expect(index).toMatchObject({ complete: true, external, unavailable: [] });
      expect(JSON.parse(result.details)).toMatchObject({ external, unavailable: [] });
    });

    it('So let’s go back to the previous example', async () => {
      const h = fixture();
      const result = await h.service.resolveSystemInput(input, h.state) as { promptEvidence: string };
      expect(result.promptEvidence).toContain('cancelled by sibling jobs=0');
      expect(result.promptEvidence).toContain('external checks=0');
      expect(result.promptEvidence).not.toContain('cancelledBySibling');
      expect(result.promptEvidence.split('\n')).toHaveLength(2);
    });

    it('Evidence that is considered an external factor can be rerun even when external failure checks are mixed', async () => {
      const h = fixture();
      h.fetchPrCiFailure.mockResolvedValue({ ...failure(), external });
      const collected = await h.service.resolveSystemInput(input, h.state) as PrCiFailure;
      h.state.systemContexts.set('collect_ci_failure', { failure: collected });
      h.state.currentStep = 'rerun_ci';

      expect(await h.service.executeEffect(effect, { type: 'rerun_ci', pr: 123, failure: collected }, h.state))
        .toMatchObject({ success: true });
      expect(h.rerunPrCi).toHaveBeenCalledOnce();
    });

    it('If you don’t want to do it, you can do it', async () => {
      const h = fixture();
      h.fetchPrCiFailure.mockResolvedValue(mixedWithFailFast());

      const result = await h.service.resolveSystemInput(input, h.state) as PrCiFailure & {
        promptEvidence: string; details: string;
      };
      expect(result).toMatchObject({ complete: true, unavailable: [] });
      const [summary, ...notes] = result.promptEvidence.split('\n').slice(0, -1);
      for (const count of ['complete=true', 'unique job logs=1', 'cancelled by sibling jobs=1', 'unavailable=0']) {
        expect(summary).toContain(count);
      }
      expect(notes.some((note) => note.includes('cancelledBySibling'))).toBe(true);
      const index = JSON.parse(readFileSync(/^Evidence index: (.+)$/m.exec(result.promptEvidence)![1]!, 'utf8')) as {
        complete: boolean; unavailable: unknown[];
        checks: Array<{ jobs: Array<{ id: number; logPath: string | null; cancelledBySibling?: boolean }> }>;
      };
      expect(index).toMatchObject({ complete: true, unavailable: [] });
      expect(index.checks.map(({ jobs }) => jobs)).toEqual([
        [{ id: 20, name: 'unit', url: `${run.url}/job/20`, logPath: expect.any(String) }],
        [{ id: 22, name: 'e2e', url: `${run.url}/job/22`, logPath: null, cancelledBySibling: true }],
      ]);
      expect(JSON.parse(result.details)).toMatchObject({ unavailable: [],
        checks: [{ jobs: [{ id: 20 }] }, { jobs: [{ id: 22, cancelledBySibling: true }] }] });

      h.state.systemContexts.set('wait_ci', { status: { headSha } });
      h.state.systemContexts.set('collect_ci_failure', { failure: result });
      h.state.structuredOutputs.set('investigate_ci', { verdict: 'external', summary: 'Transient runner failure' });
      h.state.currentStep = 'rerun_ci';
      expect(await h.service.executeEffect(effect, { type: 'rerun_ci', pr: 123, failure: result }, h.state))
        .toMatchObject({ success: true });
      expect(h.rerunPrCi).toHaveBeenCalledOnce();
    });

    it('If you’re a brother, you’re a brother. You’re a brother', async () => {
      const h = fixture();
      const orphanCancelled: PrCiFailure = { ...failure(), checks: [{ name: 'e2e', run, jobs: [cancelledBySiblingJob] }] };
      h.fetchPrCiFailure.mockResolvedValue(orphanCancelled);

      const collected = await h.service.resolveSystemInput(input, h.state) as PrCiFailure;
      expect(collected).toMatchObject({ complete: false,
        unavailable: [{ name: 'e2e', url: `${run.url}/job/22`, reason: expect.any(String) }] });
      h.state.systemContexts.set('wait_ci', { status: { headSha } });
      h.state.structuredOutputs.set('investigate_ci', { verdict: 'external', summary: 'Runner outage' });
      h.state.currentStep = 'rerun_ci';

      for (const evidence of [collected, orphanCancelled]) {
        expect(await h.service.executeEffect(effect, { type: 'rerun_ci', pr: 123, failure: evidence }, h.state))
          .toMatchObject({ success: false });
      }
      expect(h.rerunPrCi).not.toHaveBeenCalled();
    });
  });

  it('If you’re using the same method, you can use the same method to store multiple checks without job on the original page', async () => {
    const h = fixture();
    const run = failure().checks[0]!.run;
    h.fetchPrCiFailure.mockResolvedValue({ ...failure(), checks: [
      { name: 'unit', run, jobs: [] },
      { name: 'lint', run, jobs: [] },
    ] });

    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await h.service.resolveSystemInput(input, h.state) as {
        complete: boolean; unavailable: Array<{ name: string; url?: string; reason: string }>;
        checks: Array<{ name: string }>; promptEvidence: string;
      };
      const viewPath = /^Evidence index: (.+)$/m.exec(result.promptEvidence)?.[1];
      expect(viewPath).toBeDefined();
      const view = JSON.parse(readFileSync(viewPath!, 'utf8')) as typeof result;
      const canonicalDirectory = join(runDirectory, '.takt', 'runs', 'run', 'ci-evidence');
      const canonicalPath = join(canonicalDirectory,
        readdirSync(canonicalDirectory).find((name) => name.endsWith('.json'))!);
      const canonical = JSON.parse(readFileSync(canonicalPath, 'utf8')) as typeof result;
      expect(result.complete).toBe(false);
      expect(result.unavailable).toEqual([
        { name: 'unit', url: run.url, reason: 'Failed check has no job evidence' },
        { name: 'lint', url: run.url, reason: 'Failed check has no job evidence' },
      ]);
      expect(canonical.unavailable).toEqual(result.unavailable);
      expect(view.unavailable).toEqual(result.unavailable);
      expect(view.checks).toHaveLength(2);
      h.state.systemContexts.set('collect_ci_failure', { failure: result });
      expect(await h.service.executeEffect(effect, { type: 'rerun_ci', pr: 123, failure: result }, h.state))
        .toMatchObject({ success: false });
      expect(h.rerunPrCi).not.toHaveBeenCalled();
    }
  });

  it('We’re going to save the same Job URL for every checker and only once to the original text and the clone side', async () => {
    const h = fixture();
    const original = failure();
    const run = original.checks[0]!.run;
    const { log: _log, ...job } = original.checks[0]!.jobs[0]!;
    const unavailable = [
      { name: 'unit', url: job.url, reason: 'HTTP 403: cannot read log' },
      { name: 'lint', url: job.url, reason: 'HTTP 404: log unavailable' },
    ];
    h.fetchPrCiFailure.mockResolvedValue({ ...original, complete: false, checks: [
      { name: 'unit', run, jobs: [job] },
      { name: 'lint', run, jobs: [job] },
    ], unavailable });

    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await h.service.resolveSystemInput(input, h.state) as {
        complete: boolean; unavailable: typeof unavailable; promptEvidence: string;
      };
      const viewPath = /^Evidence index: (.+)$/m.exec(result.promptEvidence)?.[1];
      expect(viewPath).toBeDefined();
      const view = JSON.parse(readFileSync(viewPath!, 'utf8')) as {
        unavailable: typeof unavailable; checks: Array<{ jobs: Array<{ logPath: string | null }> }>;
      };
      const canonicalDirectory = join(runDirectory, '.takt', 'runs', 'run', 'ci-evidence');
      const manifests = readdirSync(canonicalDirectory).filter((name) => name.endsWith('.json'));
      expect(manifests).toHaveLength(1);
      const canonical = JSON.parse(readFileSync(join(canonicalDirectory, manifests[0]!), 'utf8')) as typeof view;
      expect(result.complete).toBe(false);
      expect(result.unavailable).toEqual(unavailable);
      expect(canonical.unavailable).toEqual(unavailable);
      expect(view.unavailable).toEqual(unavailable);
      expect(view.checks).toHaveLength(2);
      expect(view.checks.flatMap(({ jobs }) => jobs.map(({ logPath }) => logPath))).toEqual([null, null]);
    }
  });

  it('Do not convert pre-save cancel to lack of evidence', async () => {
    const h = fixture();
    const controller = new AbortController();
    controller.abort();
    await expect(h.service.resolveSystemInput(input, h.state, 'collect_ci_failure', {
      cache: new Map(), resolvedBindings: new Map(), prStatusFetchOptions: { signal: controller.signal },
    })).rejects.toBe(controller.signal.reason);
    expect(readdirSync(runDirectory)).toEqual(['clone']);
  });

  it('We’re going to have to do the same thing', async () => {
    const h = fixture();
    const rerun = { number: 123, headSha, runs: [{ id: 10, attempt: 1 }] };
    h.state.effectResults.set('rerun_ci', { rerun_ci: { success: true, rerun } });
    await h.service.resolveSystemInput(input, h.state);
    expect(h.fetchPrCiFailure).toHaveBeenCalledWith(123, headSha, '/project', { signal: undefined, rerun });
  });

  it('After Capcia returns the new HEAD, the old rerun information will be put to play and to hold the spent budget without passing to the failed evidence', async () => {
    const h = fixture();
    const statusInput: WorkflowSystemInput = { type: 'pr_status', source: 'current_pr', as: 'status',
      rerun_from: '{effect:rerun_ci.rerun_ci.rerun}' };
    const rerun = { number: 123, headSha, runs: [{ id: 10, attempt: 1 }] };
    h.state.effectResults.set('caccia', { caccia: { success: true, headSha } });
    h.state.effectResults.set('rerun_ci', { rerun_ci: { success: true, rerun } });
    await h.service.resolveSystemInput(statusInput, h.state);
    expect(h.fetchPrStatus).toHaveBeenLastCalledWith(123, '/project', { signal: undefined, rerun });

    const newHead = 'c'.repeat(40);
    h.state.effectResults.set('caccia', { caccia: { success: true, headSha: newHead } });
    h.state.stepIterations.set('push_ci_fix', 2);
    h.fetchPrStatus.mockResolvedValue({ number: 123, headSha: newHead, ci: { finished: true, passed: false },
      mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', reviewDecision: 'APPROVED', merged: false });
    const latestFailure = { ...failure(), headSha: newHead,
      checks: [{ ...failure().checks[0]!, run: { ...failure().checks[0]!.run, headSha: newHead, id: 11 } }] };
    h.fetchPrCiFailure.mockResolvedValue(latestFailure);
    await h.service.resolveSystemInput(statusInput, h.state);
    expect(h.fetchPrStatus).toHaveBeenLastCalledWith(123, '/project', { signal: undefined });
    h.state.systemContexts.set('wait_ci', { status: { headSha: newHead, ci: { finished: true, passed: false } } });
    const latestInput: WorkflowSystemInput = { ...input, head_sha: '{effect:caccia.caccia.headSha}' };
    expect(await h.service.resolveSystemInput(latestInput, h.state)).toMatchObject({ headSha: newHead,
      checks: latestFailure.checks, fixRounds: 2, rerunCount: 1 });
    expect(h.fetchPrCiFailure).toHaveBeenLastCalledWith(123, newHead, '/project', { signal: undefined });
    expect(await h.service.executeEffect(effect, { type: 'rerun_ci', pr: 123, failure: latestFailure }, h.state))
      .toMatchObject({ success: false });
    expect(h.rerunPrCi).not.toHaveBeenCalled();
  });

  it('It’s a very simple thing to do', async () => {
    const h = fixture();
    h.state.effectResults.set('retry_ci', { rerun_ci: { success: false, error: 'HTTP 403: rerun denied' } });
    expect(await h.service.resolveSystemInput(input, h.state)).toMatchObject({
      rerunCount: 1, recoveryError: 'HTTP 403: rerun denied',
    });
  });

  it('We’re going to have to do this in a way that’s not going to work', async () => {
    const h = fixture();
    const result = await h.service.resolveSystemInput(input, h.state, 'collect_ci_failure');
    expect(result).toMatchObject(failure());
    expect(h.fetchPrCiFailure).toHaveBeenCalledWith(123, headSha, '/project', expect.anything());
  });

  it('First, hold two laps of hash after HAD update on the fixed budget', async () => {
    const h = fixture();
    h.state.stepIterations.set('push', 1);
    h.state.stepIterations.set('caccia', 3);
    h.state.stepIterations.set('push_ci_fix', 2);
    expect(await h.service.resolveSystemInput(input, h.state, 'collect_ci_failure'))
      .toMatchObject({ fixRounds: 2, rerunCount: 0 });
  });

  it('Returns an unrecognizedProvier as a lack of concrete evidence', async () => {
    const h = fixture(false);
    expect(await h.service.resolveSystemInput(input, h.state, 'collect_ci_failure'))
      .toMatchObject({ complete: false, unavailable: expect.arrayContaining([expect.objectContaining({ reason: expect.any(String) })]) });
  });

  it('If an external factor is determined, you will still accept the failure execution after two corrections', async () => {
    const h = fixture();
    h.state.stepIterations.set('push_ci_fix', 2);
    h.state.stepIterations.set('rerun_ci', 1);
    expect(await h.service.executeEffect(effect, { type: 'rerun_ci', pr: 123, failure: failure() }, h.state))
      .toMatchObject({ success: true, rerun: { number: 123, headSha, runs: [{ id: 10, attempt: 1 }] } });
    expect(h.rerunPrCi).toHaveBeenCalledOnce();
  });

  it('We’re not going to do it again', async () => {
    const h = fixture();
    h.state.currentStep = 'retry_ci_again';
    h.state.stepIterations.set('retry_ci_again', 1);
    h.state.effectResults.set('retry_ci', { rerun_ci: { success: true,
      rerun: { number: 123, headSha, runs: [{ id: 10, attempt: 1 }] } } });
    const latestFailure = failure();
    latestFailure.checks[0]!.run.attempt = 2;
    expect(await h.service.executeEffect(effect, { type: 'rerun_ci', pr: 123, failure: latestFailure }, h.state))
      .toMatchObject({ success: false, error: 'CI rerun budget is exhausted' });
    expect(h.rerunPrCi).not.toHaveBeenCalled();
    expect(h.fetchPrStatus).not.toHaveBeenCalled();
  });

  it('The second loop of an alias doesn’t run again even if it doesn’t result in saving', async () => {
    const h = fixture();
    h.state.currentStep = 'retry_ci';
    h.state.stepIterations.set('retry_ci', 2);
    expect(await h.service.executeEffect(effect, { type: 'rerun_ci', pr: 123, failure: failure() }, h.state))
      .toMatchObject({ success: false, error: 'CI rerun budget is exhausted' });
    expect(h.rerunPrCi).not.toHaveBeenCalled();
  });

  it('Reject before rerun if HERAD has changed', async () => {
    const h = fixture();
    h.fetchPrStatus.mockResolvedValueOnce({ number: 123, headSha: 'c'.repeat(40), ci: { finished: true, passed: true },
      mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', reviewDecision: 'APPROVED', merged: false });
    expect(await h.service.executeEffect(effect, { type: 'rerun_ci', pr: 123, failure: failure() }, h.state))
      .toMatchObject({ success: false, headChanged: true });
    expect(h.rerunPrCi).not.toHaveBeenCalled();
    expect(h.fetchPrStatus).toHaveBeenCalledWith(123, '/project', { signal: undefined });
  });

  it('Deny reruns while currently failing to match get HEAD', async () => {
    const h = fixture();
    h.fetchPrStatus.mockRejectedValueOnce(new Error('HTTP 403'));
    expect(await h.service.executeEffect(effect, { type: 'rerun_ci', pr: 123, failure: failure() }, h.state))
      .toMatchObject({ success: false, error: 'HTTP 403' });
    expect(h.rerunPrCi).not.toHaveBeenCalled();
  });

  it.each(['defect', 'insufficient_evidence'])('It’s my call%s If you want to re-run', async (verdict) => {
    const h = fixture();
    h.state.structuredOutputs.set('investigate_ci', { verdict, summary: 'Not an external outage' });
    expect(await h.service.executeEffect(effect, { type: 'rerun_ci', pr: 123, failure: failure() }, h.state))
      .toMatchObject({ success: false });
    expect(h.rerunPrCi).not.toHaveBeenCalled();
  });

  it.each(['wrong-pr', 'incomplete-evidence', 'already-rerun', 'partial-rerun'])('%s All right CI Don’t start re-running', async (condition) => {
    const h = fixture();
    const evidence = failure();
    if (condition === 'incomplete-evidence') evidence.complete = false;
    if (condition === 'already-rerun' || condition === 'partial-rerun') {
      h.state.stepIterations.set('rerun_ci', 2);
      h.state.effectResults.set('rerun_ci', { rerun_ci: { success: condition === 'already-rerun',
        rerun: { number: 123, headSha, runs: [{ id: 10, attempt: 1 }] } } });
    }
    expect(await h.service.executeEffect(effect, { type: 'rerun_ci', pr: condition === 'wrong-pr' ? 999 : 123,
      failure: evidence }, h.state)).toMatchObject({ success: false });
    expect(h.rerunPrCi).not.toHaveBeenCalled();
  });
});
