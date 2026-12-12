import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mergePr } from '../infra/github/pr.js';
import { mergePrEffect } from '../infra/workflow/system/system-pr-effects.js';
import { GitHubProvider } from '../infra/github/GitHubProvider.js';
import { GitLabProvider } from '../infra/gitlab/GitLabProvider.js';
import type { SystemStepGitProvider } from '../core/workflow/system/system-step-services.js';

const { execFileSync, checkGhCli } = vi.hoisted(() => ({ execFileSync: vi.fn(), checkGhCli: vi.fn() }));
vi.mock('node:child_process', () => ({ execFileSync, execFile: vi.fn() }));
vi.mock('../infra/github/issue.js', () => ({ checkGhCli }));

function provider(): SystemStepGitProvider {
  return {
    checkCliStatus: vi.fn(), fetchIssue: vi.fn(), createIssue: vi.fn(), closeIssue: vi.fn(),
    fetchPrReviewComments: vi.fn(), listOpenIssues: vi.fn(), listOpenPrs: vi.fn(),
    findExistingPr: vi.fn(), commentOnPr: vi.fn(), closePr: vi.fn(), mergePr: vi.fn(() => ({ success: true })),
  };
}

describe('Merge method propagation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    checkGhCli.mockReturnValue({ available: true });
    execFileSync.mockReturnValue('');
  });

  it('Unspecified GitHub merge uses the old mege', () => {
    expect(mergePr(123, '/project').success).toBe(true);
    expect(execFileSync.mock.calls[0]?.[1]).toEqual(['pr', 'merge', '123', '--merge', '--delete-branch']);
  });

  it.each([true, false])('Existing workflow GitHub By default merge Run and succeed=%s effect Back', (success) => {
    if (!success) execFileSync.mockImplementationOnce(() => { throw new Error('merge rejected'); });
    expect(mergePrEffect({ cwd: '/project', projectCwd: '/project', task: 'Merge PR', gitProvider: new GitHubProvider() }, { pr: 123 }))
      .toMatchObject({ success, failed: !success });
    expect(execFileSync.mock.calls[0]).toMatchObject(['gh',
      ['pr', 'merge', '123', '--merge', '--delete-branch'], { cwd: '/project' }]);
  });

  it.each(['squash', 'merge', 'rebase'])('GitHub Merge setting method%s Pass only', (method) => {
    expect(Reflect.apply(mergePr, undefined, [123, '/project', method])).toMatchObject({ success: true });
    const args = execFileSync.mock.calls[0]?.[1] as string[];
    expect(args.filter((arg) => ['--squash', '--merge', '--rebase'].includes(arg))).toEqual([`--${method}`]);
    expect(execFileSync.mock.calls[0]?.[2]).toMatchObject({ cwd: '/project' });
  });

  it.each(['squash', 'merge', 'rebase'] as const)('effect from provider Contact Us%s and pass the original repository', (mergeMethod) => {
    const gitProvider = provider();
    const options = { cwd: '/clone', projectCwd: '/project', task: 'Merge PR', gitProvider, mergeMethod };
    expect(mergePrEffect(options, { pr: 123 })).toMatchObject({ success: true, failed: false });
    expect(gitProvider.mergePr).toHaveBeenCalledWith(123, '/project', mergeMethod);
  });

  it.each(['squash', 'merge', 'rebase'])('GitHubProvider via method%s gh Contact Us', (method) => {
    const github = new GitHubProvider();
    expect(Reflect.apply(github.mergePr, github, [123, '/project', method])).toMatchObject({ success: true });
    const args = execFileSync.mock.calls[0]?.[1] as string[];
    expect(args.filter((arg) => ['--squash', '--merge', '--rebase'].includes(arg))).toEqual([`--${method}`]);
  });

  it('Do not convert GitHub merge to success', () => {
    execFileSync.mockImplementationOnce(() => { throw new Error('merge rejected'); });
    expect(Reflect.apply(mergePr, undefined, [123, '/project', 'rebase'])).toMatchObject({ success: false });
  });

  it('We’re going to have to add a new list to the list', () => {
    const headSha = 'b'.repeat(40);
    execFileSync.mockReturnValue(headSha);
    const github = new GitHubProvider();
    expect(mergePrEffect({
      cwd: '/clone', projectCwd: '/project', task: 'Merge PR', gitProvider: github, mergeMethod: 'rebase',
      prExecutionContext: { prNumber: 123, headBranch: 'feature/pr', baseBranch: 'main',
        headSha: 'a'.repeat(40), headRepositoryUrl: '/fork', headRepositoryPushUrls: ['/fork'] },
    }, { pr: 123 })).toMatchObject({ success: true });
    expect(execFileSync.mock.calls[0]).toMatchObject(['git', ['rev-parse', 'HEAD'], { cwd: '/clone' }]);
    expect(execFileSync.mock.calls[1]).toMatchObject(['gh',
      ['pr', 'merge', '123', '--rebase', '--delete-branch', '--match-head-commit', headSha],
      { cwd: '/project' }]);
  });

  it('We’re going to do this in a couple of different ways', () => {
    execFileSync.mockReturnValue('glab available');
    const gitProvider = new GitLabProvider();
    expect(mergePrEffect({ cwd: '/project', projectCwd: '/project', task: 'Merge MR', gitProvider }, { pr: 42 }))
      .toMatchObject({ success: true, failed: false });
    expect(execFileSync).toHaveBeenCalledWith('glab', expect.arrayContaining(['mr', 'merge', '42']),
      expect.objectContaining({ cwd: '/project' }));
  });

  it('Passing the specified method to GitLab will not perform MR merge', () => {
    const gitProvider = new GitLabProvider();
    expect(mergePrEffect({ cwd: '/project', projectCwd: '/project', task: 'Merge MR', gitProvider, mergeMethod: 'squash' }, { pr: 42 }))
      .toMatchObject({ success: false, failed: true });
    expect(execFileSync).not.toHaveBeenCalled();
  });

  it('Keep errors even if a GitLab MR operation fails with a system shorthand', () => {
    execFileSync.mockImplementation((_command: string, args: string[]) => {
      if (args[0] === 'mr') throw new Error('MR merge rejected');
      return 'glab available';
    });
    expect(mergePrEffect({ cwd: '/project', projectCwd: '/project', task: 'Merge MR', gitProvider: new GitLabProvider() }, { pr: 42 }))
      .toMatchObject({ success: false, failed: true });
  });

  it('If the PI number does not match clone, refuse to merge the extension', () => {
    const gitProvider = provider();
    expect(mergePrEffect({ cwd: '/clone', projectCwd: '/project', task: 'Merge PR', gitProvider,
      prExecutionContext: { prNumber: 123, headBranch: 'feature/pr', baseBranch: 'main', headSha: 'a'.repeat(40),
        headRepositoryUrl: '/fork', headRepositoryPushUrls: ['/fork'] },
    }, { pr: 999 })).toMatchObject({ success: false, failed: true });
    expect(gitProvider.mergePr).not.toHaveBeenCalled();
  });
});
