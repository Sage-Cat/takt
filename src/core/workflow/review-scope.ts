/**
 * Determine and present the files that a task review should cover.
 *
 * For a working tree, include committed changes from the base commit to HEAD,
 * staged and unstaged changes including deletions, and untracked files that are
 * not ignored. Include tracked submodule paths conservatively because reliably
 * checking whether the submodule contents are dirty is unsafe here.
 *
 * A review may run after changes have already been committed, such as during a
 * branch review, after an agent or benchmark checkpoint commit, or after worktree
 * auto-commit. In those cases, the committed range keeps the task changes visible.
 *
 * When preparing reviewer instructions for a pull request, use its explicit
 * base and cumulative diff, plus uncommitted and untracked changes from the
 * working tree. An inferred branch base can include unrelated changes from
 * merging the base branch. Use HEAD when no head diff ref is available or when
 * already on the pull request's head branch. Otherwise, use the recorded head
 * diff ref, subject to the detached or alternate-branch handling below.
 *
 * During `--pr` runs, a revision and its re-review can happen before auto-commit.
 * Including working tree changes lets the reviewer see the revision. Snapshots
 * describe the local working tree and exclude unmaterialized pull request paths.
 */

import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import type { Language } from '../models/types.js';
import { loadTemplate } from '../../shared/prompts/index.js';
import { parseGitNulPaths as parseNulPaths } from '../../shared/utils/gitNulPaths.js';
import { escapeTemplateChars } from '#faceted-prompting';
import {
  toCloneBaseRef,
  toLocalBranchRef,
  toPullRequestBaseRef,
  toRemoteTrackingBranchRef,
} from '../../shared/utils/gitBranchValidation.js';
import { resolveMergeBase } from '../../infra/task/branchBaseCandidateResolver.js';
import { resolveBranchEntryPointFromReflog } from '../../infra/task/branchEntryPointResolver.js';
import { detectDefaultBranch } from '../../infra/task/branchList.js';
import { getCurrentBranch } from '../../infra/task/git.js';
import { buildReviewGitEnvironment } from '../../infra/task/review-git-environment.js';
import type { PullRequestContext } from './pr-context.js';
import { excludeProgressNotesPaths } from './progress-notes.js';

const GIT_MAX_BUFFER = 64 * 1024 * 1024;

/** Cap the path list in the prompt and report the number of omitted paths. */
export const REVIEW_SCOPE_MAX_LISTED_PATHS = 200;

const DETACHED_HEAD_BRANCH = 'HEAD';
const MISSING_REF_EXIT_STATUS = 1;

export type ReviewScopeBaseRange =
  /** The working directory is outside a Git repository. */
  | { readonly kind: 'not_a_git_repository' }
  /** Include committed changes from the resolved base commit to HEAD. */
  | { readonly kind: 'branch_base'; readonly baseCommit: string }
  /** HEAD is on the base branch, so there is no task commit range. */
  | { readonly kind: 'base_branch_head' }
  /** The repository has no commits yet. */
  | { readonly kind: 'no_commits' }
  /** The base could not be resolved. Omit the committed range. */
  | { readonly kind: 'unresolved'; readonly reason: string };

export interface ReviewScopeDiffRange {
  readonly baseDiffRef: string;
  readonly headDiffRef: string;
}

export type ReviewScopeSource =
  | { readonly kind: 'working_tree'; readonly baseRange: ReviewScopeBaseRange }
  | {
    readonly kind: 'pull_request';
    readonly prNumber: number;
    /** The locally available pull request diff range, when present. */
    readonly diffRange?: ReviewScopeDiffRange;
    /** Whether uncommitted or untracked files contributed to the path list. */
    readonly includesWorkingTree: boolean;
    readonly baseRange: ReviewScopeBaseRange;
  };

export type TaskReviewScope =
  | { readonly kind: 'not_a_git_repository' }
  | {
    readonly kind: 'collected';
    readonly repositoryRoot: string;
    /** Sorted, deduplicated paths relative to the repository root. */
    readonly paths: readonly string[];
    readonly source: ReviewScopeSource;
    /** Alternate index resolved relative to the original caller, if set. */
    readonly gitIndexFile?: string;
  };

/** A missing source can be skipped only when Git reports a deletion in this scope. */
export function readTaskReviewScopeDeletedPaths(scope: Extract<TaskReviewScope, { kind: 'collected' }>): Set<string> {
  const { repositoryRoot, source } = scope;
  const env = buildReviewGitEnvironment(repositoryRoot);
  if (scope.gitIndexFile !== undefined) env.GIT_INDEX_FILE = scope.gitIndexFile;
  const readDeleted = (...range: string[]): string[] => parseNulPaths(
    runGit(repositoryRoot, [
      'diff', '--no-ext-diff', '--no-textconv', '--ignore-submodules=dirty', '--no-renames',
      '--diff-filter=D', '--name-only', '-z', ...range, '--',
    ], env),
    'git diff --diff-filter=D',
  );
  const deleted = new Set([...readDeleted(), ...readDeleted('--cached')]);
  if (source.kind === 'working_tree' && source.baseRange.kind === 'branch_base') {
    for (const path of readDeleted('--cached', source.baseRange.baseCommit)) deleted.add(path);
  }
  if (source.kind === 'pull_request' && source.diffRange !== undefined) {
    const { baseDiffRef, headDiffRef } = source.diffRange;
    const rangeDeletions = readDeleted(`${baseDiffRef}...${headDiffRef}`);
    if (rangeDeletions.length > 0) {
      // A PR deletion can still be tracked in a different local checkout.
      const indexed = new Set(parseNulPaths(
        runGit(repositoryRoot, ['ls-files', '--cached', '-z'], env),
        'git ls-files --cached',
      ));
      for (const path of rangeDeletions) {
        if (!indexed.has(path)) deleted.add(path);
      }
    }
  }
  return deleted;
}

export interface TaskReviewScopeInput {
  readonly cwd: string;
  /** Only this run's progress notes are excluded, not other reports or runs. */
  readonly reportDir?: string;
  /** The base range resolved once at the run boundary. */
  readonly baseRange: ReviewScopeBaseRange;
  /** For pull request runs, include their cumulative diff and local changes. */
  readonly prContext?: PullRequestContext;
  /**
   * A shared read of untracked paths keeps the snapshot inventory and changed paths consistent.
   */
  readonly untracked?: readonly string[];
}

function runGit(cwd: string, args: string[], env: NodeJS.ProcessEnv): Buffer {
  return execFileSync('git', args, {
    cwd,
    stdio: ['ignore', 'pipe', 'pipe'],
    env,
    maxBuffer: GIT_MAX_BUFFER,
  });
}

/**
 * Return the Git exit status. Propagate spawn errors separately from nonzero command statuses.
 */
function gitExitStatus(cwd: string, args: string[], env: NodeJS.ProcessEnv): number {
  try {
    runGit(cwd, args, env);
    return 0;
  } catch (cause) {
    const status = (cause as { status?: unknown }).status;
    if (typeof status !== 'number') {
      throw cause;
    }
    return status;
  }
}

function isExistingDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch (cause) {
    const code = (cause as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return false;
    throw cause;
  }
}

function isGitRepository(cwd: string, env: NodeJS.ProcessEnv): boolean {
  try {
    runGit(cwd, ['rev-parse', '--git-dir'], env);
    return true;
  } catch (cause) {
    const error = cause as { status?: unknown; stderr?: Buffer | string };
    const diagnostic = error.stderr?.toString().trim();
    // Git uses exit 128 for both discovery failure and operational errors.
    // Only its C-locale discovery diagnostics mean that review may run without Git.
    if (error.status === 128 && (diagnostic === 'fatal: not a git repository (or any of the parent directories): .git'
      || /^fatal: not a git repository \(or any parent up to mount point [^\n]+\)\nStopping at filesystem boundary \(GIT_DISCOVERY_ACROSS_FILESYSTEM not set\)\.$/.test(diagnostic ?? ''))) {
      return false;
    }
    throw cause;
  }
}

function refExists(cwd: string, ref: string, env: NodeJS.ProcessEnv): boolean {
  const status = gitExitStatus(cwd, ['rev-parse', '--verify', '--quiet', ref], env);
  if (status === 0) {
    return true;
  }
  if (status === MISSING_REF_EXIT_STATUS) {
    return false;
  }
  throw new Error(`git rev-parse --verify ${ref} failed with exit status ${status}`);
}

function sortedUnique(paths: readonly string[]): string[] {
  return [...new Set(paths)].sort();
}

type AncestryCheck = 'ancestor' | 'not_ancestor' | 'undetermined';

/**
 * Treat statuses other than 0 and 1 as undetermined, such as when a Git object is missing. This ancestry check only narrows the base and leaves fail-fast ref and HEAD validation intact.
 */
function checkAncestry(cwd: string, ancestor: string, descendant: string, env: NodeJS.ProcessEnv): AncestryCheck {
  const status = gitExitStatus(cwd, ['merge-base', '--is-ancestor', ancestor, descendant], env);
  if (status === 0) {
    return 'ancestor';
  }
  return status === MISSING_REF_EXIT_STATUS ? 'not_ancestor' : 'undetermined';
}

/**
 * Prefer the reflog fork point only when the merge base is its ancestor. Otherwise, use the merge base, which is a common ancestor of HEAD. Choose by ancestry, independent of commit timestamps.
 */
function pickNarrowerBase(cwd: string, reflogBase: string, mergeBase: string, env: NodeJS.ProcessEnv): string {
  return checkAncestry(cwd, mergeBase, reflogBase, env) === 'ancestor' ? reflogBase : mergeBase;
}

/**
 * Prefer the base ref materialized by TAKT. Fall back to the detected default
 * branch. A resumed clone may have neither, especially when the original remote
 * was removed. In that case, use the reflog fork point if available. A missing
 * fork point leaves the base unresolved. A saved task base takes precedence over
 * this search.
 */
function resolveBaseRefCandidate(
  cwd: string,
  branch: string,
  defaultBranch: string,
  env: NodeJS.ProcessEnv,
): string | undefined {
  const candidates = [toPullRequestBaseRef(branch), defaultBranch];
  return candidates.find((ref) => refExists(cwd, ref, env));
}

function resolveMergeBaseCommit(
  cwd: string,
  branch: string,
  defaultBranch: string,
  env: NodeJS.ProcessEnv,
): string | undefined {
  const baseRef = resolveBaseRefCandidate(cwd, branch, defaultBranch, env);
  if (baseRef === undefined) {
    return undefined;
  }
  try {
    const commit = resolveMergeBase(cwd, baseRef, branch, env);
    return commit.length === 0 ? undefined : commit;
  } catch (cause) {
    // Git merge-base exits nonzero when the histories have no common ancestor.
    // Propagate spawn errors separately.
    if (typeof (cause as { status?: unknown }).status !== 'number') {
      throw cause;
    }
    return undefined;
  }
}

/**
 * Resolve the base range by scanning refs and computing a merge base. Cache stable results at the run boundary.
 */
export function resolveReviewScopeBaseRange(cwd: string): ReviewScopeBaseRange {
  // A missing Git executable and a missing cwd both produce ENOENT.
  // Check cwd first so a Git spawn failure still reaches the caller.
  if (!isExistingDirectory(cwd)) {
    return { kind: 'not_a_git_repository' };
  }
  const env = buildReviewGitEnvironment(cwd);
  if (!isGitRepository(cwd, env)) {
    return { kind: 'not_a_git_repository' };
  }
  const headStatus = gitExitStatus(cwd, ['rev-parse', '--verify', '--quiet', 'HEAD'], env);
  if (headStatus === MISSING_REF_EXIT_STATUS) {
    return { kind: 'no_commits' };
  }
  if (headStatus !== 0) {
    throw new Error(`git rev-parse --verify HEAD failed with exit status ${headStatus}`);
  }

  const branch = getCurrentBranch(cwd, env);
  if (branch === DETACHED_HEAD_BRANCH) {
    return { kind: 'unresolved', reason: 'HEAD is detached' };
  }

  const cloneBaseRef = toCloneBaseRef(branch);
  if (refExists(cwd, cloneBaseRef, env)) {
    const baseCommit = runGit(cwd, ['rev-parse', `${cloneBaseRef}^{commit}`], env).toString('utf8').trim();
    return { kind: 'branch_base', baseCommit };
  }

  const defaultBranch = detectDefaultBranch(cwd, env);
  if (branch === defaultBranch) {
    return { kind: 'base_branch_head' };
  }

  const mergeBase = resolveMergeBaseCommit(cwd, branch, defaultBranch, env);
  const reflogBase = resolveBranchEntryPointFromReflog(cwd, branch, env)?.baseCommit;
  if (mergeBase !== undefined && reflogBase !== undefined) {
    return { kind: 'branch_base', baseCommit: pickNarrowerBase(cwd, reflogBase, mergeBase, env) };
  }
  if (mergeBase !== undefined) {
    return { kind: 'branch_base', baseCommit: mergeBase };
  }
  if (reflogBase !== undefined) {
    return { kind: 'branch_base', baseCommit: reflogBase };
  }
  // Recognize existing clones from before the task commit only when their creation record is available.
  try {
    const entries = runGit(cwd, ['reflog', 'show', '--format=%H%x00%gs', toLocalBranchRef(branch)], env)
      .toString('utf8').trimEnd().split('\n');
    const creation = entries.at(-1)!;
    const separator = creation.indexOf('\0');
    if (separator !== -1 && creation.slice(separator + 1).startsWith('branch: Created from ')) {
      const creationCommit = creation.slice(0, separator);
      const headCommit = runGit(cwd, ['rev-parse', 'HEAD'], env).toString('utf8').trim();
      if (creationCommit === headCommit) {
        return { kind: 'branch_base', baseCommit: creationCommit };
      }
    }
  } catch (cause) {
    if (typeof (cause as { status?: unknown }).status !== 'number') throw cause;
  }
  return {
    kind: 'unresolved',
    reason: `no base ref for ${branch} and no branch entry point in the reflog`,
  };
}

function readUntrackedPaths(cwd: string, env: NodeJS.ProcessEnv): string[] {
  return parseNulPaths(
    runGit(cwd, ['ls-files', '--others', '--exclude-standard', '-z'], env),
    'git ls-files --others',
  );
}

function readTrackedSubmodulePaths(cwd: string, env: NodeJS.ProcessEnv): string[] {
  const entries = parseNulPaths(runGit(cwd, ['ls-files', '--stage', '-z'], env), 'git ls-files --stage');
  return entries.flatMap((entry) => {
    if (!entry.startsWith('160000 ')) return [];
    const separator = entry.indexOf('\t');
    if (separator === -1 || separator === entry.length - 1) {
      throw new Error('git ls-files --stage: gitlink entry is missing its path');
    }
    return [entry.slice(separator + 1)];
  });
}

function collectUncommittedPaths(
  cwd: string,
  untracked: readonly string[],
  env: NodeJS.ProcessEnv,
): string[] {
  // --cached also works before the first commit, comparing with the empty tree.
  const staged = parseNulPaths(
    runGit(cwd, ['diff', '--no-ext-diff', '--no-textconv', '--ignore-submodules=dirty', '--cached', '--name-only', '-z', '--'], env),
    'git diff --cached --name-only',
  );
  const unstaged = parseNulPaths(
    runGit(cwd, ['diff', '--no-ext-diff', '--no-textconv', '--ignore-submodules=dirty', '--name-only', '-z', '--'], env),
    'git diff --name-only',
  );
  // Dirty checks can run child clean filters that the parent's safe environment does not disable.
  const submodules = readTrackedSubmodulePaths(cwd, env);
  return sortedUnique([...staged, ...unstaged, ...untracked, ...submodules]);
}

function collectWorkingTreePaths(
  cwd: string,
  baseRange: ReviewScopeBaseRange,
  untracked: readonly string[],
  env: NodeJS.ProcessEnv,
): string[] {
  const workingTree = collectUncommittedPaths(cwd, untracked, env);
  const committed = baseRange.kind === 'branch_base'
    ? parseNulPaths(
      runGit(cwd, ['diff', '--no-ext-diff', '--no-textconv', '--ignore-submodules=dirty', '--name-only', '-z', baseRange.baseCommit, 'HEAD', '--'], env),
      'git diff --name-only <base> HEAD',
    )
    : [];

  return sortedUnique([...committed, ...workingTree]);
}

function resolvePullRequestBaseBranchRef(
  cwd: string,
  branch: string,
  env: NodeJS.ProcessEnv,
): string | undefined {
  const candidates = [toRemoteTrackingBranchRef(branch), toLocalBranchRef(branch)];
  return candidates.find((ref) => refExists(cwd, ref, env));
}

function materializedDiffRange(
  cwd: string,
  prContext: PullRequestContext,
  env: NodeJS.ProcessEnv,
): ReviewScopeDiffRange | undefined {
  // Include fixes committed on detached HEAD or on a different branch in --skip-git mode.
  const baseDiffRef = prContext.baseDiffRef ?? resolvePullRequestBaseBranchRef(cwd, prContext.baseBranch, env);
  const effectiveHeadDiffRef = getCurrentBranch(cwd, env) === prContext.headBranch
    ? 'HEAD' : prContext.headDiffRef ?? 'HEAD';
  if (baseDiffRef === undefined) {
    return undefined;
  }
  // PR context can originate in another checkout; its refs need not exist here.
  // Do not substitute a different range when the recorded range is unavailable.
  if (!refExists(cwd, `${baseDiffRef}^{commit}`, env) || !refExists(cwd, `${effectiveHeadDiffRef}^{commit}`, env)) {
    return undefined;
  }
  return {
    baseDiffRef,
    headDiffRef: effectiveHeadDiffRef,
  };
}

/**
 * Combine the cumulative pull request diff with local uncommitted and untracked changes from the current run.
 */
function collectPullRequestScope(
  cwd: string,
  prContext: PullRequestContext,
  baseRange: ReviewScopeBaseRange,
  workingTreePaths: readonly string[],
  env: NodeJS.ProcessEnv,
): TaskReviewScope {
  const diffRange = materializedDiffRange(cwd, prContext, env);
  const pullRequestPaths = diffRange === undefined
    ? []
    : parseNulPaths(
      runGit(cwd, [
        'diff',
        '--no-ext-diff',
        '--no-textconv',
        '--ignore-submodules=dirty',
        '--name-only',
        '-z',
        `${diffRange.baseDiffRef}...${diffRange.headDiffRef}`,
        '--',
      ], env),
      'git diff --name-only <base>...<head>',
    );

  return {
    kind: 'collected',
    repositoryRoot: cwd,
    paths: sortedUnique([...pullRequestPaths, ...workingTreePaths]),
    source: {
      kind: 'pull_request',
      prNumber: prContext.prNumber,
      ...(diffRange === undefined ? {} : { diffRange }),
      includesWorkingTree: workingTreePaths.length > 0,
      baseRange,
    },
  };
}

/** Collect the changed paths using an already resolved base range. */
export function collectTaskReviewScope(input: TaskReviewScopeInput): TaskReviewScope {
  if (input.baseRange.kind === 'not_a_git_repository') {
    return { kind: 'not_a_git_repository' };
  }
  const env = buildReviewGitEnvironment(input.cwd);
  const repositoryRoot = runGit(input.cwd, ['rev-parse', '--show-toplevel'], env).toString('utf8').replace(/\n$/, '');
  const index = env.GIT_INDEX_FILE === undefined ? {} : { gitIndexFile: env.GIT_INDEX_FILE };
  const excludeOutputs = (paths: readonly string[]): string[] => input.reportDir === undefined
    ? [...paths] : excludeProgressNotesPaths(paths, repositoryRoot, input.reportDir);
  const untracked = excludeOutputs(input.untracked ?? readUntrackedPaths(repositoryRoot, env));
  if (input.prContext !== undefined) {
    const workingTreePaths = excludeOutputs(collectUncommittedPaths(repositoryRoot, untracked, env));
    const scope = collectPullRequestScope(repositoryRoot, input.prContext, input.baseRange, workingTreePaths, env);
    return scope.kind === 'collected' ? { ...scope, ...index, paths: excludeOutputs(scope.paths) } : scope;
  }
  const workingTreePaths = excludeOutputs(collectWorkingTreePaths(repositoryRoot, input.baseRange, untracked, env));
  return {
    kind: 'collected',
    repositoryRoot,
    ...index,
    paths: workingTreePaths,
    source: { kind: 'working_tree', baseRange: input.baseRange },
  };
}

/**
 * Cache only base ranges that cannot change during the run.
 * An initial commit, Git initialization, or a branch change can invalidate other ranges.
 */
function isStableBaseRange(baseRange: ReviewScopeBaseRange): boolean {
  return baseRange.kind === 'branch_base' || baseRange.kind === 'unresolved';
}

/**
 * Cache stable base ranges by working directory. Read the working tree again for each review.
 */
export function createTaskReviewScopeResolver(deps: {
  readonly getCwd: () => string;
  readonly getPrContext: () => PullRequestContext | undefined;
  readonly getReportDir?: () => string;
}): () => TaskReviewScope {
  const stableBaseRangeByCwd = new Map<string, ReviewScopeBaseRange>();
  return () => {
    const cwd = deps.getCwd();
    const cached = stableBaseRangeByCwd.get(cwd);
    const baseRange = cached ?? resolveReviewScopeBaseRange(cwd);
    if (cached === undefined && isStableBaseRange(baseRange)) {
      stableBaseRangeByCwd.set(cwd, baseRange);
    }
    const prContext = deps.getPrContext();
    return collectTaskReviewScope({
      cwd,
      baseRange,
      reportDir: deps.getReportDir?.(),
      ...(prContext === undefined ? {} : { prContext }),
    });
  };
}

type ReviewScopeTemplateVars = Record<string, string | boolean | null>;

function buildPathVars(paths: readonly string[]): ReviewScopeTemplateVars {
  if (paths.length === 0) {
    return { noPaths: true };
  }
  const listed = paths.slice(0, REVIEW_SCOPE_MAX_LISTED_PATHS);
  const omittedCount = paths.length - listed.length;
  return {
    hasPaths: true,
    totalCount: String(paths.length),
    pathList: escapeTemplateChars(listed.map((path) => `- ${path}`).join('\n')),
    hasOmitted: omittedCount > 0,
    shownCount: String(listed.length),
    omittedCount: String(omittedCount),
  };
}

function buildBaseRangeVars(baseRange: ReviewScopeBaseRange): ReviewScopeTemplateVars {
  switch (baseRange.kind) {
    case 'not_a_git_repository':
      return { notRepository: true };
    case 'branch_base':
      return {
        isBranchBase: true,
        baseCommit: escapeTemplateChars(baseRange.baseCommit.slice(0, 12)),
      };
    case 'base_branch_head':
      return { isBaseBranchHead: true };
    case 'no_commits':
      return { isNoCommits: true };
    case 'unresolved':
      return {
        isBaseUnresolved: true,
        baseUnresolvedReason: escapeTemplateChars(baseRange.reason),
      };
  }
}

function buildSourceVars(source: ReviewScopeSource): ReviewScopeTemplateVars {
  if (source.kind !== 'pull_request') {
    return buildBaseRangeVars(source.baseRange);
  }
  const prNumber = String(source.prNumber);
  if (source.diffRange === undefined) {
    return { isPullRequestWithoutDiffRange: true, prNumber };
  }
  return {
    isPullRequest: true,
    prNumber,
    diffRange: escapeTemplateChars(
      `${source.diffRange.baseDiffRef}...${source.diffRange.headDiffRef}`,
    ),
    ...(source.includesWorkingTree ? { includesWorkingTree: true } : { noWorkingTreeChange: true }),
  };
}

function buildScopeVars(scope: TaskReviewScope | undefined): ReviewScopeTemplateVars {
  if (scope === undefined) {
    return { notComputed: true };
  }
  if (scope.kind === 'not_a_git_repository') {
    return { notRepository: true };
  }
  return { ...buildPathVars(scope.paths), ...buildSourceVars(scope.source) };
}

/**
 * Render {review_scope}, including an explicit notice when the scope is unavailable.
 */
export function renderTaskReviewScope(
  scope: TaskReviewScope | undefined,
  language: Language,
): string {
  return loadTemplate('parts/review_scope', language, buildScopeVars(scope)).trim();
}
