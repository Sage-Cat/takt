/**
 * Task Foreviews for Tasks
 *
 * # Work tree calculation from)
 *
 * The next summation. When the review runs, changes to the branch already will be made.
 * The distance from HEAD to HEAD is empty for the committed structure.
 * If you don't include it, you can't see any changes from the receipt.
 * Workflow and bench checks which the agent himself commits
 * It'll happen in a re-review of the auto-demanded clones.
 * - base commit. HERAD commit change
 * - The index taged difference and unstagd variance of working tree.)
 * - Excluded after file predefined)
 * - Locked submodule passable dirty because it cannot be determined safely.)
 *
 * This work tree calculation is shared to determine the consistent range of the preview subject.
 *
 * # PR Scope-instance extension)
 *
 * prContext In the execution that has PR  diff range `base...head` and uncommitted changes
 * So we're going to show you a sum set of untraceable files.
 * Use the clear base bases of PR, as they include changes on the base side that have been brought in at the sync.
 * If you don't have diff ref, then you have the current HEST, if you have a specified number.
 * Others headDiffRef Use it.`--pr`
 * It's a stream that says, "Take in the PR review comment and fix."
 * The work tree will be changed. And the headDiffRef will only show up after commitment.
 * So let's go ahead and do that.
 * The correction loop will give the victim the pre-correction shape.
 *
 * This calculation is just an extension of the injection to the relief instructions.
 * We're going to have to go back to "prContext" to see how to record the work tree for cwd.
 * I don't include the unspoiled P.P. path.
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

/** The upper limit to prevent the prompt hypertrophy. The excess is omitted by specifying the number of remaining items. */
export const REVIEW_SCOPE_MAX_LISTED_PATHS = 200;

const DETACHED_HEAD_BRANCH = 'HEAD';
const MISSING_REF_EXIT_STATUS = 1;

export type ReviewScopeBaseRange =
  /** cwd  git Not a repository. */
  | { readonly kind: 'not_a_git_repository' }
  /** The base commitment has been established, including changes made from there to HEAD. */
  | { readonly kind: 'branch_base'; readonly baseCommit: string }
  /** current branch base The branch itself. There is no task-derived commit range. */
  | { readonly kind: 'base_branch_head' }
  /** Commits are still 1 An endless repository. */
  | { readonly kind: 'no_commits' }
  /** base I couldn’t specify the commited changes. */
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
    /** Local materialize He did PR  diff range.Not yet materialize Okay undefined. */
    readonly diffRange?: ReviewScopeDiffRange;
    /** Uncommitted Changes and Untracked Files paths How did you contribute? */
    readonly includesWorkingTree: boolean;
    readonly baseRange: ReviewScopeBaseRange;
  };

export type TaskReviewScope =
  | { readonly kind: 'not_a_git_repository' }
  | {
    readonly kind: 'collected';
    readonly repositoryRoot: string;
    /** Deduplication/Sorted repository relative path. */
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
  /** I solved it once on the border. */
  readonly baseRange: ReviewScopeBaseRange;
  /** PR Only the origin execution is set.PR targets cumulative differences and uncommitted changes and untracked. */
  readonly prContext?: PullRequestContext;
  /**
   * I've read in the same moment an infusion to share the abandoned.
   * I'm going to pass the source of Inventory and changedPaths to get the same read.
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
 * Returns the end code for the git. spawn failed, uninstalled installations) will be sent out without going through a word.
 * It's another fact that "I couldn't execute the command" and "Got returned false" is another fact.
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
 * The 0th of 1 is due to object loss, such as 128) is treated as "undetermined."
 * The base narrowing is optimization, and it's not worth stopping the execution here.
 * The entire base solution fail-fastref test continues.
 */
function checkAncestry(cwd: string, ancestor: string, descendant: string, env: NodeJS.ProcessEnv): AncestryCheck {
  const status = gitExitStatus(cwd, ['merge-base', '--is-ancestor', ancestor, descendant], env);
  if (status === 0) {
    return 'ancestor';
  }
  return status === MISSING_REF_EXIT_STATUS ? 'not_ancestor' : 'undetermined';
}

/**
 * We're going to have to make sure that we're not missing anything.
 * The rest is guaranteed to be a common ancestor with HEAD.
 * Select amerge-base. Choose it by ancestor relations, not by commitment date or date.
 */
function pickNarrowerBase(cwd: string, reflogBase: string, mergeBase: string, env: NodeJS.ProcessEnv): string {
  return checkAncestry(cwd, mergeBase, reflogBase, env) === 'ancestor' ? reflogBase : mergeBase;
}

/**
 * Choose ref, which is your face-base partner.
 * If you have a clone that deletes the "origine" request, then it's a priority, otherwise it's detected.
 * This candidate column will be needed because there is no base branch locally.
 * The stored base of the new task will be used directly ahead of this candidate search.
 * We're going to have to close the existing branch to make sure it doesn't exist.
 * (In that case, to reflog, if it is not, put it as a constraint on unresolvated dcs.)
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
    // The history is independent of the common ancestor.
    // The failure will be sent out without breaking down here.
    if (typeof (cause as { status?: unknown }).status !== 'number') {
      throw cause;
    }
    return undefined;
  }
}

/**
 * We're going to have to figure out how to do that.
 * Run and hold (createTaskReviewScopeResolver).
 */
export function resolveReviewScopeBaseRange(cwd: string): ReviewScopeBaseRange {
  // spawnSync I’m sorry git ”There’s no room.”cwd It’s the same when there’s no ”no.” ENOENT return.
  // If you're not familiar with this, you're not going to have to do it.
  // (Do not destroy the fact that you could not send it to non-a_git_repository.)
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
  // Only if you can check the creation records will you handle the pre-committed existing ones.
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
  // In --skip-git, we'll also subject you to detached HEAD and the changes you committed to another name branch.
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
 * The volume difference in PR, and the sum of unsubscribed and untraceable files.
 * `--pr` is a flow with modification, so the changes made in the same execution are included.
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

/** Resolved base receives and calculates the set of files to be changed. */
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
 * The base doesn't cache any transfer to another kind during the run.
 * `no_commits` First commit `branch_base` / `base_branch_head` Hey
 * `not_a_git_repository`  `git init` Hey worktree It’s a very simple process. It’s very simple
 * `base_branch_head` Change from branch to branch. - Especially `no_commits`
 * If you hold it, you will never see the tracking changes made after your first commitment.
 * `branch_base`(And then I said, ”Well, I don’t want to do that.” `unresolved`(The state of clue is
 * Keep only (which won't recover during the run) and avoid ref searching again.
 */
function isStableBaseRange(baseRange: ReviewScopeBaseRange): boolean {
  return baseRange.kind === 'branch_base' || baseRange.kind === 'unresolved';
}

/**
 * The solution to this problem that we're going to make on the run boundary is not going to work during the run.
 * The work tree works, so I'll read it again every time.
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
 * Build the text of {review_scope}.
 * (If you can't get a scope, you won't get an empty letter that resolves the fact.)
 */
export function renderTaskReviewScope(
  scope: TaskReviewScope | undefined,
  language: Language,
): string {
  return loadTemplate('parts/review_scope', language, buildScopeVars(scope)).trim();
}
