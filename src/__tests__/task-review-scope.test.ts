/**
 * Calculation of the reviews change object file set).
 *
 * So let's go back and see what we can do.
 * Workflow and bench checks which the agent himself commits
 * (Laughter)
 * The difference will be empty, and unless you include the range of commitments, the changes will be invisible.
 *
 * The execution from PR is not the work tree but the diff range of PR. Clean
 * Do not inject "0 changes" into the structure to preview PR on the base branch.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync, unlinkSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  collectTaskReviewScope,
  createTaskReviewScopeResolver,
  readTaskReviewScopeDeletedPaths,
  resolveReviewScopeBaseRange,
  type TaskReviewScope,
} from '../core/workflow/review-scope.js';
import { createPullRequestContext } from '../core/workflow/pr-context.js';

function createCanonicalTempDirectory(prefix: string): string {
  // Git reports the canonical root with forward slashes, including on Windows.
  return realpathSync(mkdtempSync(join(tmpdir(), prefix))).split(sep).join('/');
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf-8',
    stdio: 'pipe',
    env: {
      ...process.env,
      // Isolations from the running environment Gitconf. core. excludesFile and initial. defaultBranch
      // Do not let user configurations such as include. gpgsign destroy fixture's expected value.
      GIT_CONFIG_GLOBAL: devNull,
      GIT_CONFIG_SYSTEM: devNull,
      GIT_AUTHOR_NAME: 'TAKT test',
      GIT_AUTHOR_EMAIL: 'takt-test@example.invalid',
      GIT_COMMITTER_NAME: 'TAKT test',
      GIT_COMMITTER_EMAIL: 'takt-test@example.invalid',
    },
  }).trim();
}

function commitAll(cwd: string, message: string): void {
  git(cwd, 'add', '-A');
  git(cwd, 'commit', '--quiet', '--no-verify', '-m', message);
}

function collectScope(cwd: string): TaskReviewScope {
  return collectTaskReviewScope({ cwd, baseRange: resolveReviewScopeBaseRange(cwd) });
}

function collectedPaths(cwd: string): readonly string[] {
  const scope = collectScope(cwd);
  if (scope.kind !== 'collected') {
    throw new Error(`expected a collected scope, got ${scope.kind}`);
  }
  return scope.paths;
}

describe('collectTaskReviewScope', () => {
  let repo: string;

  beforeEach(() => {
    repo = createCanonicalTempDirectory('takt-review-scope-');
    git(repo, 'init', '--quiet', '--initial-branch=main');
    writeFileSync(join(repo, 'base.ts'), 'export const base = 1;\n');
    writeFileSync(join(repo, 'untouched.ts'), 'export const untouched = 1;\n');
    commitAll(repo, 'base');
  });

  afterEach(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  it('reports zero changes on a clean base branch', () => {
    expect(collectScope(repo)).toEqual({
      kind: 'collected',
      repositoryRoot: repo,
      paths: [],
      source: { kind: 'working_tree', baseRange: { kind: 'base_branch_head' } },
    });
  });

  it('collects uncommitted working-tree changes, deletions and untracked files', () => {
    writeFileSync(join(repo, 'base.ts'), 'export const base = 2;\n');
    writeFileSync(join(repo, 'added.ts'), 'export const added = 1;\n');
    unlinkSync(join(repo, 'untouched.ts'));

    expect(collectedPaths(repo)).toEqual(['added.ts', 'base.ts', 'untouched.ts']);
  });

  it('uses the caller-relative alternate index for staged-only changes from a subdirectory', () => {
    const callerCwd = join(repo, 'app');
    mkdirSync(callerCwd);
    try {
      vi.stubEnv('GIT_INDEX_FILE', join(repo, '.git', 'review-index'));
      git(repo, 'read-tree', 'HEAD');
      writeFileSync(join(repo, 'base.ts'), 'export const base = 2;\n');
      git(callerCwd, 'add', '../base.ts');
      writeFileSync(join(repo, 'base.ts'), 'export const base = 1;\n');
      vi.stubEnv('GIT_INDEX_FILE', '../.git/review-index');

      expect(collectedPaths(callerCwd)).toEqual(['base.ts']);
    } finally { vi.unstubAllEnvs(); }
    expect(collectedPaths(repo)).toEqual([]);
  });

  it('uses the caller-relative alternate index to distinguish deletion from skip-worktree', ({ onTestFinished }) => {
    onTestFinished(() => { vi.unstubAllEnvs(); });
    const callerCwd = join(repo, 'app');
    mkdirSync(callerCwd);
    git(repo, 'update-index', '--skip-worktree', 'base.ts');
    vi.stubEnv('GIT_INDEX_FILE', join(repo, '.git', 'review-index'));
    git(callerCwd, 'read-tree', 'HEAD');
    git(callerCwd, 'rm', '../base.ts');
    vi.stubEnv('GIT_INDEX_FILE', '../.git/review-index');

    const scope = collectScope(callerCwd);

    expect(scope).toMatchObject({ kind: 'collected', paths: ['base.ts'] });
    if (scope.kind !== 'collected') throw new Error('Expected a collected scope');
    expect(readTaskReviewScopeDeletedPaths(scope)).toEqual(new Set(['base.ts']));
  });

  it('collects committed changes on a task branch when the working tree is clean', () => {
    git(repo, 'checkout', '--quiet', '-b', 'takt/20260807-feature');
    writeFileSync(join(repo, 'implemented.ts'), 'export const implemented = 1;\n');
    commitAll(repo, 'takt: implement');

    const scope = collectScope(repo);

    expect(scope.kind).toBe('collected');
    if (scope.kind !== 'collected') return;
    expect(scope.paths).toEqual(['implemented.ts']);
    expect(scope.source).toEqual({
      kind: 'working_tree',
      baseRange: { kind: 'branch_base', baseCommit: expect.any(String) },
    });
    expect(git(repo, 'status', '--porcelain')).toBe('');
  });

  it('collects the union of committed, uncommitted and untracked changes', () => {
    git(repo, 'checkout', '--quiet', '-b', 'takt/20260807-feature');
    writeFileSync(join(repo, 'committed.ts'), 'export const committed = 1;\n');
    commitAll(repo, 'takt: implement');
    writeFileSync(join(repo, 'base.ts'), 'export const base = 3;\n');
    writeFileSync(join(repo, 'untracked.ts'), 'export const untracked = 1;\n');

    expect(collectedPaths(repo)).toEqual(['base.ts', 'committed.ts', 'untracked.ts']);
  });

  it('excludes gitignored files', () => {
    writeFileSync(join(repo, '.gitignore'), 'ignored.ts\n');
    commitAll(repo, 'ignore');
    writeFileSync(join(repo, 'ignored.ts'), 'export const ignored = 1;\n');
    writeFileSync(join(repo, 'tracked-change.ts'), 'export const tracked = 1;\n');

    expect(collectedPaths(repo)).toEqual(['tracked-change.ts']);
  });

  it('reports that the directory is not a git repository', () => {
    const plainDir = createCanonicalTempDirectory('takt-review-scope-plain-');
    try {
      expect(collectScope(plainDir)).toEqual({ kind: 'not_a_git_repository' });
    } finally {
      rmSync(plainDir, { recursive: true, force: true });
    }
  });

  it('reports not-a-repository for a directory that does not exist', () => {
    expect(collectScope(join(repo, 'missing-dir'))).toEqual({ kind: 'not_a_git_repository' });
  });

  it('lists untracked files when the repository has no commits yet', () => {
    const fresh = createCanonicalTempDirectory('takt-review-scope-empty-');
    try {
      git(fresh, 'init', '--quiet', '--initial-branch=main');
      writeFileSync(join(fresh, 'first.ts'), 'export const first = 1;\n');

      expect(collectScope(fresh)).toEqual({
        kind: 'collected',
        repositoryRoot: fresh,
        paths: ['first.ts'],
        source: { kind: 'working_tree', baseRange: { kind: 'no_commits' } },
      });
    } finally {
      rmSync(fresh, { recursive: true, force: true });
    }
  });

  it('falls back to working-tree-only scope and says so when the base cannot be resolved', () => {
    git(repo, 'checkout', '--quiet', '-b', 'takt/20260807-feature');
    writeFileSync(join(repo, 'implemented.ts'), 'export const implemented = 1;\n');
    commitAll(repo, 'takt: implement');
    // Drop reflog, erase the base branch, and take the branch clues from both ends.
    rmSync(join(repo, '.git', 'logs'), { recursive: true, force: true });
    git(repo, 'branch', '-D', 'main');
    writeFileSync(join(repo, 'base.ts'), 'export const base = 4;\n');

    const scope = collectScope(repo);

    expect(scope.kind).toBe('collected');
    if (scope.kind !== 'collected') return;
    expect(scope.paths).toEqual(['base.ts']);
    expect(scope.source).toEqual({
      kind: 'working_tree',
      baseRange: { kind: 'unresolved', reason: expect.stringContaining('no base ref') },
    });
  });

  it('resolves the base from refs/takt/base when the base branch is absent (isolated clone)', () => {
    const baseCommit = git(repo, 'rev-parse', 'HEAD');
    git(repo, 'checkout', '--quiet', '-b', 'takt/20260807-feature');
    git(repo, 'update-ref', 'refs/takt/base/takt/20260807-feature', baseCommit);
    writeFileSync(join(repo, 'implemented.ts'), 'export const implemented = 1;\n');
    commitAll(repo, 'takt: implement');
    rmSync(join(repo, '.git', 'logs'), { recursive: true, force: true });
    git(repo, 'branch', '-D', 'main');

    expect(resolveReviewScopeBaseRange(repo)).toEqual({ kind: 'branch_base', baseCommit });
    expect(collectedPaths(repo)).toEqual(['implemented.ts']);
  });

  it('uses the merge base when the reflog branch point is an ancestor of the merge base', () => {
    // If you include a base branch, then themerge-base will move on after the reflog branch.
    git(repo, 'checkout', '--quiet', '-b', 'takt/20260807-feature');
    writeFileSync(join(repo, 'implemented.ts'), 'export const implemented = 1;\n');
    commitAll(repo, 'takt: implement');
    git(repo, 'checkout', '--quiet', 'main');
    writeFileSync(join(repo, 'main-only.ts'), 'export const mainOnly = 1;\n');
    commitAll(repo, 'main moves on');
    const mergeBase = git(repo, 'rev-parse', 'HEAD');
    git(repo, 'checkout', '--quiet', 'takt/20260807-feature');
    git(repo, 'merge', '--quiet', '--no-edit', 'main');

    expect(resolveReviewScopeBaseRange(repo)).toEqual({ kind: 'branch_base', baseCommit: mergeBase });
    expect(collectedPaths(repo)).toEqual(['implemented.ts']);
  });

  it('keeps the saved clone creation base when the reflog entry point is newer', () => {
    const baseCommit = git(repo, 'rev-parse', 'HEAD');
    const branch = 'takt/task-with-rotated-reflog';
    git(repo, 'checkout', '--quiet', '-b', branch);
    git(repo, 'update-ref', `refs/takt/base/${branch}`, baseCommit);
    writeFileSync(join(repo, 'first.ts'), 'export const first = 1;\n');
    commitAll(repo, 'first task change');
    git(repo, 'reflog', 'delete', `${branch}@{1}`);
    writeFileSync(join(repo, 'second.ts'), 'export const second = 1;\n');
    commitAll(repo, 'second task change');

    expect(resolveReviewScopeBaseRange(repo)).toEqual({ kind: 'branch_base', baseCommit });
    expect(collectedPaths(repo)).toEqual(['first.ts', 'second.ts']);
  });

  it('uses the reflog branch point when the merge base is its ancestor', () => {
    const firstCommit = git(repo, 'rev-parse', 'HEAD');
    writeFileSync(join(repo, 'mid.ts'), 'export const mid = 1;\n');
    commitAll(repo, 'mid');
    writeFileSync(join(repo, 'top.ts'), 'export const top = 1;\n');
    commitAll(repo, 'top');
    const branchPoint = git(repo, 'rev-parse', 'HEAD');

    git(repo, 'checkout', '--quiet', '-b', 'takt/20260807-feature');
    // It's going to be a little bit more complicated than that.
    // The commitment is an ancestor of the threshold of reflog, so we will take the branch of reflog.
    git(repo, 'reset', '--hard', '--quiet', firstCommit);
    writeFileSync(join(repo, 'implemented.ts'), 'export const implemented = 1;\n');
    commitAll(repo, 'takt: implement');

    expect(git(repo, 'merge-base', 'main', 'takt/20260807-feature')).toBe(firstCommit);
    expect(resolveReviewScopeBaseRange(repo)).toEqual({
      kind: 'branch_base',
      baseCommit: branchPoint,
    });
  });

  it('uses the merge base when the reflog branch point is unrelated, even with a later commit date', () => {
    const commonBase = git(repo, 'rev-parse', 'HEAD');
    writeFileSync(join(repo, 'main-only.ts'), 'export const mainOnly = 1;\n');
    commitAll(repo, 'main advances');
    const mergeBase = git(repo, 'rev-parse', 'HEAD');

    git(repo, 'checkout', '--quiet', '-b', 'takt/reflog-source', commonBase);
    vi.stubEnv('GIT_COMMITTER_DATE', '2030-01-01T00:00:00+00:00');
    try {
      writeFileSync(join(repo, 'reflog-only.ts'), 'export const reflogOnly = 1;\n');
      commitAll(repo, 'reflog branch point');
    } finally {
      vi.unstubAllEnvs();
    }
    const reflogBase = git(repo, 'rev-parse', 'HEAD');
    git(repo, 'checkout', '--quiet', '-b', 'takt/20260807-feature', 'takt/reflog-source');
    git(repo, 'reset', '--hard', '--quiet', mergeBase);
    writeFileSync(join(repo, 'implemented.ts'), 'export const implemented = 1;\n');
    commitAll(repo, 'takt: implement');

    expect(Date.parse(git(repo, 'show', '-s', '--format=%cI', reflogBase)))
      .toBeGreaterThan(Date.parse(git(repo, 'show', '-s', '--format=%cI', mergeBase)));
    expect(git(repo, 'merge-base', 'main', 'takt/20260807-feature')).toBe(mergeBase);
    expect(resolveReviewScopeBaseRange(repo)).toEqual({ kind: 'branch_base', baseCommit: mergeBase });
  });
});

describe('pull request derived scope', () => {
  let repo: string;
  let baseRef: string;
  let headRef: string;

  beforeEach(() => {
    repo = createCanonicalTempDirectory('takt-review-scope-pr-');
    git(repo, 'init', '--quiet', '--initial-branch=main');
    writeFileSync(join(repo, 'base.ts'), 'export const base = 1;\n');
    commitAll(repo, 'base');
    baseRef = 'refs/takt/pr-base/main';
    headRef = 'refs/heads/feature';
    git(repo, 'update-ref', baseRef, git(repo, 'rev-parse', 'HEAD'));
    git(repo, 'checkout', '--quiet', '-b', 'feature');
    writeFileSync(join(repo, 'pr-change.ts'), 'export const prChange = 1;\n');
    commitAll(repo, 'pr change');
    // The review is empty.
    git(repo, 'checkout', '--quiet', 'main');
  });

  afterEach(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  function prContext(materialized: boolean) {
    return createPullRequestContext({
      source: 'pr_review',
      prNumber: 42,
      baseBranch: 'main',
      headBranch: 'feature',
      baseBranchSource: 'pull_request',
      ...(materialized ? { baseDiffRef: baseRef, headDiffRef: headRef } : {}),
    });
  }

  function collectWithPr(materialized: boolean): TaskReviewScope {
    return collectTaskReviewScope({
      cwd: repo,
      baseRange: resolveReviewScopeBaseRange(repo),
      prContext: prContext(materialized),
    });
  }

  it('uses the PR diff range when the working tree is clean', () => {
    const withoutPr = collectScope(repo);
    expect(withoutPr).toEqual({
      kind: 'collected',
      repositoryRoot: repo,
      paths: [],
      source: { kind: 'working_tree', baseRange: { kind: 'base_branch_head' } },
    });

    expect(collectWithPr(true)).toEqual({
      kind: 'collected',
      repositoryRoot: repo,
      paths: ['pr-change.ts'],
      source: {
        kind: 'pull_request',
        prNumber: 42,
        diffRange: { baseDiffRef: baseRef, headDiffRef: headRef },
        includesWorkingTree: false,
        baseRange: { kind: 'base_branch_head' },
      },
    });
  });

  // `--pr`  PR Review the flow to import and modify comments. Same execution
  // Since the work tree changes, the changes must be included in the preview.
  it('unions the PR diff range with local changes made during the run', () => {
    writeFileSync(join(repo, 'fix-for-review.ts'), 'export const fix = 1;\n');
    writeFileSync(join(repo, 'base.ts'), 'export const base = 2;\n');

    const scope = collectWithPr(true);

    expect(scope.kind).toBe('collected');
    if (scope.kind !== 'collected') return;
    expect(scope.paths).toEqual(['base.ts', 'fix-for-review.ts', 'pr-change.ts']);
    expect(scope.source).toEqual({
      kind: 'pull_request',
      prNumber: 42,
      diffRange: { baseDiffRef: baseRef, headDiffRef: headRef },
      includesWorkingTree: true,
      baseRange: { kind: 'base_branch_head' },
    });
  });

  it('excludes synced base changes while including uncommitted fixes on re-review', () => {
    git(repo, 'checkout', '--quiet', 'feature');
    const resolve = createTaskReviewScopeResolver({
      getCwd: () => repo,
      getPrContext: () => prContext(true),
    });
    expect(resolve()).toMatchObject({ paths: ['pr-change.ts'] });

    git(repo, 'checkout', '--quiet', 'main');
    writeFileSync(join(repo, 'main-only.ts'), 'export const mainOnly = 1;\n');
    commitAll(repo, 'base advances');
    git(repo, 'update-ref', baseRef, git(repo, 'rev-parse', 'HEAD'));
    git(repo, 'checkout', '--quiet', 'feature');
    git(repo, 'merge', '--quiet', '--no-edit', 'main');

    expect(resolve()).toMatchObject({ paths: ['pr-change.ts'] });

    writeFileSync(join(repo, 'staged-fix.ts'), 'export const stagedFix = 1;\n');
    git(repo, 'add', 'staged-fix.ts');
    writeFileSync(join(repo, 'untracked-fix.ts'), 'export const untrackedFix = 1;\n');
    unlinkSync(join(repo, 'base.ts'));

    expect(resolve()).toMatchObject({
      paths: ['base.ts', 'pr-change.ts', 'staged-fix.ts', 'untracked-fix.ts'],
      source: { includesWorkingTree: true },
    });
  });

  it('includes newly committed fixes from HEAD when the PR head ref is stale', () => {
    git(repo, 'checkout', '--quiet', 'feature');
    headRef = 'refs/takt/pr-head/42';
    git(repo, 'update-ref', headRef, git(repo, 'rev-parse', 'HEAD'));
    const resolve = createTaskReviewScopeResolver({
      getCwd: () => repo,
      getPrContext: () => prContext(true),
    });
    expect(resolve()).toMatchObject({ paths: ['pr-change.ts'] });

    writeFileSync(join(repo, 'committed-fix.ts'), 'export const committedFix = 1;\n');
    unlinkSync(join(repo, 'pr-change.ts'));
    commitAll(repo, 'commit review fix');

    expect(resolve()).toMatchObject({
      paths: ['committed-fix.ts'],
      source: { diffRange: { baseDiffRef: baseRef, headDiffRef: 'HEAD' }, includesWorkingTree: false },
    });
  });

  it.each([undefined, 'refs/takt/pr-head/another-checkout'])('keeps committed PR changes on the head branch when the recorded head ref is %s', (recordedHeadRef) => {
    git(repo, 'checkout', '--quiet', 'feature');
    writeFileSync(join(repo, 'committed-fix.ts'), 'export const committedFix = 1;\n');
    commitAll(repo, 'commit review fix');
    const context = recordedHeadRef === undefined
      ? prContext(false) : { ...prContext(true), headDiffRef: recordedHeadRef };

    const scope = collectTaskReviewScope({
      cwd: repo,
      baseRange: resolveReviewScopeBaseRange(repo),
      prContext: createPullRequestContext(context),
    });

    expect(scope).toMatchObject({
      paths: ['committed-fix.ts', 'pr-change.ts'],
      source: {
        diffRange: { baseDiffRef: recordedHeadRef === undefined ? 'refs/heads/main' : baseRef, headDiffRef: 'HEAD' },
        includesWorkingTree: false,
      },
    });
  });

  it('uses the explicit PR head ref and excludes committed changes on another branch', () => {
    git(repo, 'checkout', '--quiet', '-b', 'other');
    writeFileSync(join(repo, 'other-only.ts'), 'export const otherOnly = 1;\n');
    commitAll(repo, 'unrelated local commit');
    writeFileSync(join(repo, 'base.ts'), 'export const base = 2;\n');

    expect(collectWithPr(true)).toMatchObject({
      paths: ['base.ts', 'pr-change.ts'],
      source: { diffRange: { baseDiffRef: baseRef, headDiffRef: headRef } },
    });
  });

  it.each(['local', 'remote-tracking', 'remote-tracking-with-stale-local'])('keeps fixes in scope before and after commit without diff refs (%s base)', (baseLocation) => {
    const context = createPullRequestContext({ ...prContext(false), baseBranch: 'release' });
    const explicitBaseRef = baseLocation === 'local' ? 'refs/heads/release' : 'refs/remotes/origin/release';
    git(repo, 'update-ref', explicitBaseRef, git(repo, 'rev-parse', 'main'));
    if (baseLocation === 'remote-tracking-with-stale-local') {
      git(repo, 'branch', 'release', 'main');
    }
    git(repo, 'checkout', '--quiet', 'feature');
    const resolve = createTaskReviewScopeResolver({
      getCwd: () => repo,
      getPrContext: () => context,
    });
    expect(resolve()).toMatchObject({ paths: ['pr-change.ts'] });

    git(repo, 'checkout', '--quiet', 'main');
    writeFileSync(join(repo, 'base-only.ts'), 'export const baseOnly = 1;\n');
    commitAll(repo, 'base advances');
    git(repo, 'update-ref', explicitBaseRef, git(repo, 'rev-parse', 'HEAD'));
    git(repo, 'checkout', '--quiet', 'feature');
    git(repo, 'merge', '--quiet', '--no-edit', explicitBaseRef);

    expect(resolve()).toMatchObject({
      paths: ['pr-change.ts'],
      source: { diffRange: { baseDiffRef: explicitBaseRef, headDiffRef: 'HEAD' } },
    });

    writeFileSync(join(repo, 'base.ts'), 'export const base = 2;\n');
    writeFileSync(join(repo, 'staged-fix.ts'), 'export const stagedFix = 1;\n');
    git(repo, 'add', 'staged-fix.ts');
    writeFileSync(join(repo, 'untracked-fix.ts'), 'export const untrackedFix = 1;\n');
    const expectedPaths = ['base.ts', 'pr-change.ts', 'staged-fix.ts', 'untracked-fix.ts'];
    const refsBefore = git(repo, 'show-ref');
    const statusBefore = git(repo, 'status', '--porcelain');

    expect(resolve()).toMatchObject({ paths: expectedPaths, source: { includesWorkingTree: true } });
    expect(git(repo, 'show-ref')).toBe(refsBefore);
    expect(git(repo, 'status', '--porcelain')).toBe(statusBefore);

    commitAll(repo, 'commit review fixes');

    expect(resolve()).toMatchObject({ paths: expectedPaths, source: { includesWorkingTree: false } });
  });

  it.each(['detached', 'renamed'])('keeps committed fixes in scope without diff refs on a %s checkout', (checkout) => {
    git(repo, 'update-ref', 'refs/remotes/origin/feature', git(repo, 'rev-parse', 'main'));
    git(repo, 'checkout', '--quiet', ...(checkout === 'detached'
      ? ['--detach', 'feature'] : ['-b', 'review-fixes', 'feature']));
    const resolve = createTaskReviewScopeResolver({
      getCwd: () => repo,
      getPrContext: () => prContext(false),
    });
    expect(resolve()).toMatchObject({ paths: ['pr-change.ts'] });

    writeFileSync(join(repo, 'committed-fix.ts'), 'export const committedFix = 1;\n');
    unlinkSync(join(repo, 'pr-change.ts'));
    commitAll(repo, 'commit review fix');

    expect(resolve()).toMatchObject({
      paths: ['committed-fix.ts'],
      source: { diffRange: { baseDiffRef: 'refs/heads/main', headDiffRef: 'HEAD' }, includesWorkingTree: false },
    });
  });

  it('lists only uncommitted changes when the explicit PR base cannot be resolved', () => {
    git(repo, 'checkout', '--quiet', 'feature');
    writeFileSync(join(repo, 'fix-for-review.ts'), 'export const fix = 1;\n');

    const scope = collectTaskReviewScope({
      cwd: repo,
      baseRange: resolveReviewScopeBaseRange(repo),
      prContext: createPullRequestContext({ ...prContext(false), baseBranch: 'missing-base' }),
    });

    expect(scope.kind).toBe('collected');
    if (scope.kind !== 'collected') return;
    expect(scope.paths).toEqual(['fix-for-review.ts']);
    expect(scope.source).toEqual({
      kind: 'pull_request',
      prNumber: 42,
      includesWorkingTree: true,
      baseRange: { kind: 'branch_base', baseCommit: expect.any(String) },
    });
  });

  it('forwards the PR context through the engine-boundary resolver', () => {
    const resolve = createTaskReviewScopeResolver({
      getCwd: () => repo,
      getPrContext: () => prContext(true),
    });

    const scope = resolve();

    expect(scope.kind).toBe('collected');
    if (scope.kind !== 'collected') return;
    expect(scope.paths).toEqual(['pr-change.ts']);
    expect(scope.source.kind).toBe('pull_request');
  });

  it('preserves PR context and local changes without substituting a range when a recorded ref is unavailable', () => {
    git(repo, 'update-ref', '-d', baseRef);
    writeFileSync(join(repo, 'local-fix.ts'), 'export const fix = 1;\n');

    expect(collectWithPr(true)).toEqual({
      kind: 'collected',
      repositoryRoot: repo,
      paths: ['local-fix.ts'],
      source: {
        kind: 'pull_request', prNumber: 42, includesWorkingTree: true,
        baseRange: { kind: 'base_branch_head' },
      },
    });
  });
});

describe('createTaskReviewScopeResolver', () => {
  let repo: string;

  beforeEach(() => {
    repo = createCanonicalTempDirectory('takt-review-scope-resolver-');
    git(repo, 'init', '--quiet', '--initial-branch=main');
    writeFileSync(join(repo, 'base.ts'), 'export const base = 1;\n');
    commitAll(repo, 'base');
    git(repo, 'checkout', '--quiet', '-b', 'takt/20260807-feature');
    writeFileSync(join(repo, 'implemented.ts'), 'export const implemented = 1;\n');
    commitAll(repo, 'takt: implement');
  });

  afterEach(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  it.each(['config', 'ownership', 'executable'] as const)('propagates Git %s errors through the scope resolver', (failure) => {
    const resolve = createTaskReviewScopeResolver({ getCwd: () => repo, getPrContext: () => undefined });
    try {
      vi.stubEnv('GIT_CONFIG_GLOBAL', devNull);
      vi.stubEnv('GIT_CONFIG_SYSTEM', devNull);
      if (failure === 'config') writeFileSync(join(repo, '.git', 'config'), '[invalid\n');
      else if (failure === 'ownership') vi.stubEnv('GIT_TEST_ASSUME_DIFFERENT_OWNER', '1');
      else vi.stubEnv('PATH', join(repo, 'no-executables'));

      expect(() => resolve()).toThrow();
    } finally { vi.unstubAllEnvs(); }
  });

  it('keeps the resolved base across calls while re-reading the working tree', () => {
    const resolve = createTaskReviewScopeResolver({
      getCwd: () => repo,
      getPrContext: () => undefined,
    });

    const first = resolve();
    expect(first.kind).toBe('collected');
    if (first.kind !== 'collected') return;
    expect(first.paths).toEqual(['implemented.ts']);
    const firstSource = first.source;

    writeFileSync(join(repo, 'later.ts'), 'export const later = 1;\n');
    const second = resolve();

    expect(second.kind).toBe('collected');
    if (second.kind !== 'collected') return;
    expect(second.paths).toEqual(['implemented.ts', 'later.ts']);
    expect(second.source).toEqual(firstSource);
  });

  // Keeping no_commensions will make the first-committed tracking changes permanent.
  it('re-resolves the base after the first commit lands in an empty repository', () => {
    const fresh = createCanonicalTempDirectory('takt-review-scope-empty-resolver-');
    try {
      git(fresh, 'init', '--quiet', '--initial-branch=main');
      writeFileSync(join(fresh, 'first.ts'), 'export const first = 1;\n');
      const resolve = createTaskReviewScopeResolver({
        getCwd: () => fresh,
        getPrContext: () => undefined,
      });

      const beforeCommit = resolve();
      expect(beforeCommit).toEqual({
        kind: 'collected',
        repositoryRoot: fresh,
        paths: ['first.ts'],
        source: { kind: 'working_tree', baseRange: { kind: 'no_commits' } },
      });

      commitAll(fresh, 'first');
      writeFileSync(join(fresh, 'first.ts'), 'export const first = 2;\n');
      const afterCommit = resolve();

      expect(afterCommit).toEqual({
        kind: 'collected',
        repositoryRoot: fresh,
        paths: ['first.ts'],
        source: { kind: 'working_tree', baseRange: { kind: 'base_branch_head' } },
      });
    } finally {
      rmSync(fresh, { recursive: true, force: true });
    }
  });

  // Not_a_git_repository
  it('re-resolves once a directory becomes a git repository', () => {
    const plain = createCanonicalTempDirectory('takt-review-scope-plain-resolver-');
    try {
      const resolve = createTaskReviewScopeResolver({
        getCwd: () => plain,
        getPrContext: () => undefined,
      });
      expect(resolve()).toEqual({ kind: 'not_a_git_repository' });

      git(plain, 'init', '--quiet', '--initial-branch=main');
      writeFileSync(join(plain, 'new.ts'), 'export const created = 1;\n');

      expect(resolve()).toEqual({
        kind: 'collected',
        repositoryRoot: plain,
        paths: ['new.ts'],
        source: { kind: 'working_tree', baseRange: { kind: 'no_commits' } },
      });
    } finally {
      rmSync(plain, { recursive: true, force: true });
    }
  });
});
