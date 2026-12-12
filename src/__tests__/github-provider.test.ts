/**
 * Tests for GitHubProvider and getGitProvider factory.
 *
 * GitHubProvider should delegate each method to the corresponding function
 * in github/issue.ts and github/pr.ts.
 * getGitProvider() should return a singleton GitProvider instance.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockCheckGhCli,
  mockFetchIssue,
  mockListOpenIssues,
  mockListOpenPrs,
  mockCreateIssue,
  mockCloseIssue,
  mockCommentOnIssue,
  mockFindExistingPr,
  mockCommentOnPr,
  mockClosePr,
  mockCreatePullRequest,
  mockFetchPrReviewComments,
  mockMergePr,
  mockFetchPrStatus,
  mockFetchPrDetails,
  mockFetchPrSelectionData,
} = vi.hoisted(() => ({
  mockCheckGhCli: vi.fn(),
  mockFetchIssue: vi.fn(),
  mockListOpenIssues: vi.fn(),
  mockListOpenPrs: vi.fn(),
  mockCreateIssue: vi.fn(),
  mockCloseIssue: vi.fn(),
  mockCommentOnIssue: vi.fn(),
  mockFindExistingPr: vi.fn(),
  mockCommentOnPr: vi.fn(),
  mockClosePr: vi.fn(),
  mockCreatePullRequest: vi.fn(),
  mockFetchPrReviewComments: vi.fn(),
  mockMergePr: vi.fn(),
  mockFetchPrStatus: vi.fn(),
  mockFetchPrDetails: vi.fn(),
  mockFetchPrSelectionData: vi.fn(),
}));

vi.mock('../infra/github/issue.js', () => ({
  checkGhCli: (...args: unknown[]) => mockCheckGhCli(...args),
  fetchIssue: (...args: unknown[]) => mockFetchIssue(...args),
  listOpenIssues: (...args: unknown[]) => mockListOpenIssues(...args),
  createIssue: (...args: unknown[]) => mockCreateIssue(...args),
  closeIssue: (...args: unknown[]) => mockCloseIssue(...args),
  commentOnIssue: (...args: unknown[]) => mockCommentOnIssue(...args),
}));

vi.mock('../infra/github/pr.js', () => ({
  listOpenPrs: (...args: unknown[]) => mockListOpenPrs(...args),
  findExistingPr: (...args: unknown[]) => mockFindExistingPr(...args),
  commentOnPr: (...args: unknown[]) => mockCommentOnPr(...args),
  closePr: (...args: unknown[]) => mockClosePr(...args),
  createPullRequest: (...args: unknown[]) => mockCreatePullRequest(...args),
  fetchPrReviewComments: (...args: unknown[]) => mockFetchPrReviewComments(...args),
  mergePr: (...args: unknown[]) => mockMergePr(...args),
  fetchPrStatus: (...args: unknown[]) => mockFetchPrStatus(...args),
  fetchPrDetails: (...args: unknown[]) => mockFetchPrDetails(...args),
  fetchPrSelectionData: (...args: unknown[]) => mockFetchPrSelectionData(...args),
}));

import { GitHubProvider } from '../infra/github/GitHubProvider.js';
import { getGitProvider } from '../infra/git/index.js';
import type { CommentResult, IssueCommentResult, PrReviewData } from '../infra/git/index.js';
import type { PrListItem } from '../infra/git/types.js';
import { createIssueSuccess } from './helpers/createIssueResult.js';
import { parseGitHubPullRequestTarget } from '../infra/github/pull-request-target.js';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('GitHubProvider', () => {
  it('binds merge PR operations to one published target without changing the default provider', async () => {
    const target = parseGitHubPullRequestTarget('https://ghe.example.test/acme/target/pull/123');
    const defaultProvider = getGitProvider();
    const provider = new GitHubProvider(target);
    await provider.fetchPrDetails(123, '/source');
    await provider.fetchPrStatus(123, '/source');
    provider.fetchPrReviewComments(123, '/source');
    provider.commentOnPr(123, 'reviewed', '/source');
    provider.mergePr(123, '/source', 'squash', 'head');
    provider.closePr(123, '/source');
    expect(mockFetchPrDetails).toHaveBeenCalledWith(123, '/source', undefined, target);
    expect(mockFetchPrStatus).toHaveBeenCalledWith(123, '/source', undefined, target);
    expect(mockFetchPrReviewComments).toHaveBeenCalledWith(123, '/source', target);
    expect(mockCommentOnPr).toHaveBeenCalledWith(123, 'reviewed', '/source', target);
    expect(mockMergePr).toHaveBeenCalledWith(123, '/source', 'squash', 'head', target);
    expect(mockClosePr).toHaveBeenCalledWith(123, '/source', target);
    expect(getGitProvider()).toBe(defaultProvider);
    expect(() => provider.mergePr(456, '/source')).toThrow('does not match');
    expect(mockMergePr).toHaveBeenCalledOnce();
  });

  it('Refer to the result of the selection using the specified number and cwd', async () => {
    const data = { number: 10, title: 'Guide', body: 'Instructions', files: ['docs/guide.md'] };
    mockFetchPrSelectionData.mockReturnValue(data);
    const provider = new GitHubProvider();
    const fetch = Reflect.get(provider, 'fetchPrSelectionData');
    expect(fetch).toBeTypeOf('function');
    expect(await Reflect.apply(fetch, provider, [10, '/project'])).toEqual(data);
    expect(mockFetchPrSelectionData).toHaveBeenCalledWith(10, '/project');
  });

  it('Do not convert the loss of the source to a normal empty list', async () => {
    mockFetchPrSelectionData.mockImplementation(() => { throw new Error('selection data unavailable'); });
    const provider = new GitHubProvider();
    const fetch = Reflect.get(provider, 'fetchPrSelectionData');
    expect(fetch).toBeTypeOf('function');
    await expect(async () => Reflect.apply(fetch, provider, [10, '/project'])).rejects.toThrow();
    expect(mockFetchPrSelectionData).toHaveBeenCalledWith(10, '/project');
  });

  it.each([undefined, { allPages: true }])('PR Specifying the list%j to delegate', (options) => {
    mockListOpenPrs.mockReturnValue([]);
    expect(new GitHubProvider().listOpenPrs('/project', options)).toEqual([]);
    expect(mockListOpenPrs).toHaveBeenCalledWith('/project', options);
  });
  it('We’re not going to use the ”if” function again, but we’re not going to use the ”if.”', () => {
    const consumed = vi.fn();
    const item: PrListItem = { number: 123, author: 'alice', base_branch: 'main', head_branch: 'feature/123',
      managed_by_takt: false, labels: [], same_repository: true, draft: false, updated_at: '2026-10-08T00:00:00Z' };
    mockListOpenPrs.mockReturnValue((function* () {
      consumed();
      yield item;
    })());
    const prs = new GitHubProvider().listOpenPrs('/project', { allPages: true });
    expect(consumed).not.toHaveBeenCalled();
    expect(Array.from(prs)).toEqual([item]);
    expect(consumed).toHaveBeenCalledOnce();
    expect(mockListOpenPrs).toHaveBeenCalledWith('/project', { allPages: true });
  });
  it('Assign P metatatata and state fetch by specified number and cwd', async () => {
    const provider = new GitHubProvider();
    mockFetchPrDetails.mockResolvedValue({ number: 123, baseBranch: 'main', sameRepository: true });
    mockFetchPrStatus.mockResolvedValue({ number: 123, merged: false });
    expect(await provider.fetchPrDetails(123, '/project')).toEqual({ number: 123, baseBranch: 'main', sameRepository: true });
    const options = { timeoutMs: 100, signal: new AbortController().signal };
    expect(await provider.fetchPrStatus(123, '/project', options)).toEqual({ number: 123, merged: false });
    expect(mockFetchPrDetails).toHaveBeenCalledWith(123, '/project', undefined);
    expect(mockFetchPrStatus).toHaveBeenCalledWith(123, '/project', options);
  });
  describe('checkCliStatus', () => {
    it('Returns the result of checkGhClips)', () => {
      // Given
      const status = { available: true };
      mockCheckGhCli.mockReturnValue(status);
      const provider = new GitHubProvider();

      // When
      const result = provider.checkCliStatus();

      // Then
      expect(mockCheckGhCli).toHaveBeenCalledWith(process.cwd());
      expect(result).toEqual(status);
    });

    it('If gh CLI is not available, return available: fose', () => {
      // Given
      mockCheckGhCli.mockReturnValue({ available: false, error: 'gh is not installed' });
      const provider = new GitHubProvider();

      // When
      const result = provider.checkCliStatus();

      // Then
      expect(mockCheckGhCli).toHaveBeenCalledWith(process.cwd());
      expect(result.available).toBe(false);
      if (result.available) throw new Error('Expected unavailable CLI');
      expect(result.error).toBe('gh is not installed');
    });

    it('If cwd is specified, forward it to checkGhCli', () => {
      // Given
      const status = { available: true };
      mockCheckGhCli.mockReturnValue(status);
      const provider = new GitHubProvider();

      // When
      const result = provider.checkCliStatus('/worktree/clone');

      // Then
      expect(mockCheckGhCli).toHaveBeenCalledWith('/worktree/clone');
      expect(result).toEqual(status);
    });

    it('When cwd is omitted, pass process.cwd () as a fallback', () => {
      // Given
      mockCheckGhCli.mockReturnValue({ available: true });
      const provider = new GitHubProvider();

      // When
      provider.checkCliStatus();

      // Then
      expect(mockCheckGhCli).toHaveBeenCalledWith(process.cwd());
    });
  });

  describe('fetchIssue', () => {
    it('fetchIssue(n) delegates and returns results', () => {
      // Given
      const issue = { number: 42, title: 'Test issue', body: 'Body', labels: [], comments: [] };
      mockFetchIssue.mockReturnValue(issue);
      const provider = new GitHubProvider();

      // When
      const result = provider.fetchIssue(42);

      // Then
      expect(mockFetchIssue).toHaveBeenCalledWith(42, process.cwd());
      expect(result).toEqual(issue);
    });

    it('cwd If you specify fetchIssue Transfer as it is', () => {
      // Given
      const issue = { number: 10, title: 'Issue', body: '', labels: [], comments: [] };
      mockFetchIssue.mockReturnValue(issue);
      const provider = new GitHubProvider();

      // When
      const result = provider.fetchIssue(10, '/worktree/clone');

      // Then
      expect(mockFetchIssue).toHaveBeenCalledWith(10, '/worktree/clone');
      expect(result).toEqual(issue);
    });

    it('When cwd is omitted, pass process.cwd () as a fallback', () => {
      // Given
      const issue = { number: 20, title: 'Issue', body: '', labels: [], comments: [] };
      mockFetchIssue.mockReturnValue(issue);
      const provider = new GitHubProvider();

      // When
      provider.fetchIssue(20);

      // Then
      expect(mockFetchIssue).toHaveBeenCalledWith(20, process.cwd());
    });
  });

  describe('listOpenIssues', () => {
    it('listOpenIssues() delegates and returns results', () => {
      const issues = [
        { number: 586, title: 'Repo issue', labels: ['takt-managed'], updated_at: '2026-04-20T12:00:00Z' },
      ];
      mockListOpenIssues.mockReturnValue(issues);
      const provider = new GitHubProvider();

      const result = provider.listOpenIssues();

      expect(mockListOpenIssues).toHaveBeenCalledWith(process.cwd());
      expect(result).toEqual(issues);
    });

    it('cwd If you specify listOpenIssues Transfer as it is', () => {
      const issues = [
        { number: 586, title: 'Repo issue', labels: ['takt-managed'], updated_at: '2026-04-20T12:00:00Z' },
      ];
      mockListOpenIssues.mockReturnValue(issues);
      const provider = new GitHubProvider();

      const result = provider.listOpenIssues('/worktree/clone');

      expect(mockListOpenIssues).toHaveBeenCalledWith('/worktree/clone');
      expect(result).toEqual(issues);
    });
  });

  describe('createIssue', () => {
    it('createIssue(opts) delegates and returns results', () => {
      // Given
      const opts = { title: 'New issue', body: 'Description' };
      const issueResult = createIssueSuccess(1, 'https://github.com/org/repo/issues/1');
      mockCreateIssue.mockReturnValue(issueResult);
      const provider = new GitHubProvider();

      // When
      const result = provider.createIssue(opts);

      // Then
      expect(mockCreateIssue).toHaveBeenCalledWith(opts, process.cwd());
      expect(result).toEqual(issueResult);
    });

    it('If label is included, leave the tops as they are', () => {
      // Given
      const opts = { title: 'Bug', body: 'Details', labels: ['bug', 'urgent'] };
      mockCreateIssue.mockReturnValue(createIssueSuccess(2, 'https://github.com/org/repo/issues/2'));
      const provider = new GitHubProvider();

      // When
      provider.createIssue(opts);

      // Then
      expect(mockCreateIssue).toHaveBeenCalledWith(opts, process.cwd());
    });

    it('cwd If you specify createIssue Transfer as it is', () => {
      // Given
      const opts = { title: 'Issue', body: 'Body' };
      mockCreateIssue.mockReturnValue(createIssueSuccess(3, 'https://github.com/org/repo/issues/3'));
      const provider = new GitHubProvider();

      // When
      provider.createIssue(opts, '/worktree/clone');

      // Then
      expect(mockCreateIssue).toHaveBeenCalledWith(opts, '/worktree/clone');
    });

    it('When cwd is omitted, pass process.cwd () as a fallback', () => {
      // Given
      const opts = { title: 'Issue', body: 'Body' };
      mockCreateIssue.mockReturnValue(createIssueSuccess(4, 'https://github.com/org/repo/issues/4'));
      const provider = new GitHubProvider();

      // When
      provider.createIssue(opts);

      // Then
      expect(mockCreateIssue).toHaveBeenCalledWith(opts, process.cwd());
    });
  });

  describe('closeIssue', () => {
    it('closeIssue(issueNumber, comment, cwd) delegates and returns results', () => {
      const closeResult = { success: true };
      mockCloseIssue.mockReturnValue(closeResult);
      const provider = new GitHubProvider();

      const result = provider.closeIssue(938, 'Compensation comment', '/project');

      expect(mockCloseIssue).toHaveBeenCalledWith(938, 'Compensation comment', '/project');
      expect(result).toEqual(closeResult);
    });

    it('If failure occurs, leave the error result to the left', () => {
      mockCloseIssue.mockReturnValue({ success: false, error: 'close blocked' });
      const provider = new GitHubProvider();

      const result = provider.closeIssue(938, 'Compensation comment', '/project');

      expect(result).toEqual({ success: false, error: 'close blocked' });
    });

    it('When cwd is omitted, pass process.cwd () as a fallback', () => {
      mockCloseIssue.mockReturnValue({ success: true });
      const provider = new GitHubProvider();

      provider.closeIssue(938, 'Compensation comment');

      expect(mockCloseIssue).toHaveBeenCalledWith(938, 'Compensation comment', process.cwd());
    });
  });

  describe('findExistingPr', () => {
    it('findExistingPr(branch, cwd) Contact Us PR return', () => {
      // Given
      const pr = { number: 10, url: 'https://github.com/org/repo/pull/10' };
      mockFindExistingPr.mockReturnValue(pr);
      const provider = new GitHubProvider();

      // When
      const result = provider.findExistingPr('feat/my-feature', '/project');

      // Then
      expect(mockFindExistingPr).toHaveBeenCalledWith('feat/my-feature', '/project');
      expect(result).toEqual(pr);
    });

    it('If PR does not exist, return undefined', () => {
      // Given
      mockFindExistingPr.mockReturnValue(undefined);
      const provider = new GitHubProvider();

      // When
      const result = provider.findExistingPr('feat/no-pr', '/project');

      // Then
      expect(result).toBeUndefined();
    });

    it('If cwd is specified, transfer it directly to findExistingPr', () => {
      // Given
      const pr = { number: 20, url: 'https://github.com/org/repo/pull/20' };
      mockFindExistingPr.mockReturnValue(pr);
      const provider = new GitHubProvider();

      // When
      const result = provider.findExistingPr('feat/branch', '/worktree/clone');

      // Then
      expect(mockFindExistingPr).toHaveBeenCalledWith('feat/branch', '/worktree/clone');
      expect(result).toEqual(pr);
    });

    it('When cwd is omitted, pass process.cwd () as a fallback', () => {
      // Given
      mockFindExistingPr.mockReturnValue(undefined);
      const provider = new GitHubProvider();

      // When
      provider.findExistingPr('feat/branch');

      // Then
      expect(mockFindExistingPr).toHaveBeenCalledWith('feat/branch', process.cwd());
    });
  });

  describe('createPullRequest', () => {
    it('createPullRequest(opts, cwd) delegates and returns results', () => {
      // Given
      const opts = { branch: 'feat/new', title: 'My PR', body: 'PR body', draft: false };
      const prResult = { success: true, url: 'https://github.com/org/repo/pull/5' };
      mockCreatePullRequest.mockReturnValue(prResult);
      const provider = new GitHubProvider();

      // When
      const result = provider.createPullRequest(opts, '/project');

      // Then
      expect(mockCreatePullRequest).toHaveBeenCalledWith(opts, '/project');
      expect(result).toEqual(prResult);
    });

    it('draft: If true, leave the opts as it is', () => {
      // Given
      const opts = { branch: 'feat/draft', title: 'Draft PR', body: 'body', draft: true };
      mockCreatePullRequest.mockReturnValue({ success: true, url: 'https://github.com/org/repo/pull/6' });
      const provider = new GitHubProvider();

      // When
      provider.createPullRequest(opts, '/project');

      // Then
      expect(mockCreatePullRequest).toHaveBeenCalledWith(expect.objectContaining({ draft: true }), '/project');
    });

    it('cwd If you specify createPullRequest Transfer as it is', () => {
      // Given
      const opts = { branch: 'feat/x', title: 'PR', body: 'body', draft: false };
      mockCreatePullRequest.mockReturnValue({ success: true, url: 'https://github.com/org/repo/pull/7' });
      const provider = new GitHubProvider();

      // When
      provider.createPullRequest(opts, '/worktree/clone');

      // Then
      expect(mockCreatePullRequest).toHaveBeenCalledWith(opts, '/worktree/clone');
    });

    it('When cwd is omitted, pass process.cwd () as a fallback', () => {
      // Given
      const opts = { branch: 'feat/y', title: 'PR', body: 'body', draft: false };
      mockCreatePullRequest.mockReturnValue({ success: true, url: 'https://github.com/org/repo/pull/8' });
      const provider = new GitHubProvider();

      // When
      provider.createPullRequest(opts);

      // Then
      expect(mockCreatePullRequest).toHaveBeenCalledWith(opts, process.cwd());
    });
  });

  describe('commentOnPr', () => {
    it('commentOnPr(prNumber, body, cwd) Contact Us CommentResult return', () => {
      const commentResult: CommentResult = { success: true };
      mockCommentOnPr.mockReturnValue(commentResult);
      const provider = new GitHubProvider();

      // When
      const result = provider.commentOnPr(42, 'Updated!', '/project');

      // Then
      expect(mockCommentOnPr).toHaveBeenCalledWith(42, 'Updated!', '/project');
      expect(result).toEqual(commentResult);
    });

    it('If comment fails, leave the error result to the left', () => {
      // Given
      const commentResult: CommentResult = { success: false, error: 'Permission denied' };
      mockCommentOnPr.mockReturnValue(commentResult);
      const provider = new GitHubProvider();

      // When
      const result = provider.commentOnPr(42, 'comment', '/project');

      // Then
      expect(result.success).toBe(false);
      expect(result.error).toBe('Permission denied');
    });

    it('cwd If you specify commentOnPr Transfer as it is', () => {
      // Given
      const commentResult: CommentResult = { success: true };
      mockCommentOnPr.mockReturnValue(commentResult);
      const provider = new GitHubProvider();

      // When
      provider.commentOnPr(10, 'body', '/worktree/clone');

      // Then
      expect(mockCommentOnPr).toHaveBeenCalledWith(10, 'body', '/worktree/clone');
    });

    it('When cwd is omitted, pass process.cwd () as a fallback', () => {
      // Given
      const commentResult: CommentResult = { success: true };
      mockCommentOnPr.mockReturnValue(commentResult);
      const provider = new GitHubProvider();

      // When
      provider.commentOnPr(10, 'body');

      // Then
      expect(mockCommentOnPr).toHaveBeenCalledWith(10, 'body', process.cwd());
    });
  });

  describe('commentOnIssue', () => {
    it('commentOnIssue(issueNumber, body, cwd) delegates and returns results', () => {
      const commentResult: IssueCommentResult = { success: true };
      mockCommentOnIssue.mockReturnValue(commentResult);
      const provider = new GitHubProvider();

      const result = provider.commentOnIssue(999, 'Created an execution issue: #999', '/project');

      expect(mockCommentOnIssue).toHaveBeenCalledWith(999, 'Created an execution issue: #999', '/project');
      expect(result).toEqual(commentResult);
    });

    it('If you post a comment, you’re going to return the result with a reason', () => {
      const commentResult: IssueCommentResult = { success: false, error: 'Permission denied' };
      mockCommentOnIssue.mockReturnValue(commentResult);
      const provider = new GitHubProvider();

      const result = provider.commentOnIssue(999, 'comment', '/project');

      expect(result).toEqual(commentResult);
    });

    it('cwd When omitted commentOnIssue  process.cwd() Passing', () => {
      mockCommentOnIssue.mockReturnValue({ success: true });
      const provider = new GitHubProvider();

      provider.commentOnIssue(999, 'body');

      expect(mockCommentOnIssue).toHaveBeenCalledWith(999, 'body', process.cwd());
    });
  });

  describe('fetchPrReviewComments', () => {
    it('fetchPrReviewComments(n) delegates and returns results', () => {
      // Given
      const prReview: PrReviewData = {
        number: 456,
        title: 'Fix bug',
        body: 'Description',
        url: 'https://github.com/org/repo/pull/456',
        headRefName: 'fix/bug',
        comments: [],
        reviews: [{ author: 'reviewer', body: 'Fix this' }],
        files: ['src/index.ts'],
      };
      mockFetchPrReviewComments.mockReturnValue(prReview);
      const provider = new GitHubProvider();

      // When
      const result = provider.fetchPrReviewComments(456);

      // Then
      expect(mockFetchPrReviewComments).toHaveBeenCalledWith(456, process.cwd());
      expect(result).toEqual(prReview);
    });

    it('cwd If you specify fetchPrReviewComments Transfer as it is', () => {
      // Given
      const prReview: PrReviewData = {
        number: 100,
        title: 'PR',
        body: '',
        url: 'https://github.com/org/repo/pull/100',
        headRefName: 'feat/x',
        comments: [],
        reviews: [],
        files: [],
      };
      mockFetchPrReviewComments.mockReturnValue(prReview);
      const provider = new GitHubProvider();

      // When
      const result = provider.fetchPrReviewComments(100, '/worktree/clone');

      // Then
      expect(mockFetchPrReviewComments).toHaveBeenCalledWith(100, '/worktree/clone');
      expect(result).toEqual(prReview);
    });

    it('When cwd is omitted, pass process.cwd () as a fallback', () => {
      // Given
      const prReview: PrReviewData = {
        number: 200,
        title: 'PR',
        body: '',
        url: 'https://github.com/org/repo/pull/200',
        headRefName: 'feat/y',
        comments: [],
        reviews: [],
        files: [],
      };
      mockFetchPrReviewComments.mockReturnValue(prReview);
      const provider = new GitHubProvider();

      // When
      provider.fetchPrReviewComments(200);

      // Then
      expect(mockFetchPrReviewComments).toHaveBeenCalledWith(200, process.cwd());
    });
  });

  describe('mergePr', () => {
    it('mergePr(prNumber, cwd) Contact Us MergeResult return', () => {
      mockMergePr.mockReturnValue({ success: true });
      const provider = new GitHubProvider();

      const result = provider.mergePr(42, '/project');

      expect(mockMergePr.mock.calls[0]?.slice(0, 2)).toEqual([42, '/project']);
      expect(result).toEqual({ success: true });
    });

    it('If failure occurs, leave the error result to the left', () => {
      mockMergePr.mockReturnValue({ success: false, error: 'merge blocked' });
      const provider = new GitHubProvider();

      const result = provider.mergePr(42, '/project');

      expect(result).toEqual({ success: false, error: 'merge blocked' });
    });

    it('When cwd is omitted, pass process.cwd () as a fallback', () => {
      mockMergePr.mockReturnValue({ success: true });
      const provider = new GitHubProvider();

      provider.mergePr(42);

      expect(mockMergePr.mock.calls[0]?.slice(0, 2)).toEqual([42, process.cwd()]);
    });
  });

  describe('closePr', () => {
    it('closePr(prNumber, cwd) Contact Us MergeResult Returns the results of compatibility', () => {
      mockClosePr.mockReturnValue({ success: true });
      const provider = new GitHubProvider() as unknown as {
        closePr(prNumber: number, cwd?: string): { success: boolean; error?: string };
      };

      const result = provider.closePr(42, '/project');

      expect(mockClosePr).toHaveBeenCalledWith(42, '/project');
      expect(result).toEqual({ success: true });
    });

    it('If failure occurs, leave the error result to the left', () => {
      mockClosePr.mockReturnValue({ success: false, error: 'close blocked' });
      const provider = new GitHubProvider() as unknown as {
        closePr(prNumber: number, cwd?: string): { success: boolean; error?: string };
      };

      const result = provider.closePr(42, '/project');

      expect(result).toEqual({ success: false, error: 'close blocked' });
    });

    it('When cwd is omitted, pass process.cwd () as a fallback', () => {
      mockClosePr.mockReturnValue({ success: true });
      const provider = new GitHubProvider() as unknown as {
        closePr(prNumber: number, cwd?: string): { success: boolean; error?: string };
      };

      provider.closePr(42);

      expect(mockClosePr).toHaveBeenCalledWith(42, process.cwd());
    });
  });
});

describe('getGitProvider', () => {

  it('Singleton returns the same instance every call)', () => {
    // When
    const provider1 = getGitProvider();
    const provider2 = getGitProvider();

    // Then
    expect(provider1).toBe(provider2);
  });
});
