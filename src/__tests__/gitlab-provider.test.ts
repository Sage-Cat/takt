/**
 * Tests for GitLabProvider delegation and GitProvider factory integration.
 *
 * GitLabProvider should delegate each method to the corresponding function
 * in gitlab/issue.ts and gitlab/pr.ts, mirroring the GitHubProvider pattern.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockCheckGlabCli,
  mockFetchIssue,
  mockListOpenIssues,
  mockCreateIssue,
  mockCloseIssue,
  mockCommentOnIssue,
  mockFindExistingMr,
  mockCommentOnMr,
  mockCloseMr,
  mockCreateMergeRequest,
  mockFetchMrReviewComments,
  mockMergeMr,
} = vi.hoisted(() => ({
  mockCheckGlabCli: vi.fn(),
  mockFetchIssue: vi.fn(),
  mockListOpenIssues: vi.fn(),
  mockCreateIssue: vi.fn(),
  mockCloseIssue: vi.fn(),
  mockCommentOnIssue: vi.fn(),
  mockFindExistingMr: vi.fn(),
  mockCommentOnMr: vi.fn(),
  mockCloseMr: vi.fn(),
  mockCreateMergeRequest: vi.fn(),
  mockFetchMrReviewComments: vi.fn(),
  mockMergeMr: vi.fn(),
}));

vi.mock('../infra/gitlab/utils.js', () => ({
  checkGlabCli: (...args: unknown[]) => mockCheckGlabCli(...args),
  parseJson: (raw: string, context: string) => {
    try { return JSON.parse(raw); } catch { throw new Error(`glab returned invalid JSON (${context})`); }
  },
  fetchAllPages: vi.fn(),
}));

vi.mock('../infra/gitlab/issue.js', () => ({
  fetchIssue: (...args: unknown[]) => mockFetchIssue(...args),
  listOpenIssues: (...args: unknown[]) => mockListOpenIssues(...args),
  createIssue: (...args: unknown[]) => mockCreateIssue(...args),
  closeIssue: (...args: unknown[]) => mockCloseIssue(...args),
  commentOnIssue: (...args: unknown[]) => mockCommentOnIssue(...args),
}));

vi.mock('../infra/gitlab/pr.js', () => ({
  findExistingMr: (...args: unknown[]) => mockFindExistingMr(...args),
  commentOnMr: (...args: unknown[]) => mockCommentOnMr(...args),
  closeMr: (...args: unknown[]) => mockCloseMr(...args),
  createMergeRequest: (...args: unknown[]) => mockCreateMergeRequest(...args),
  fetchMrReviewComments: (...args: unknown[]) => mockFetchMrReviewComments(...args),
  mergeMr: (...args: unknown[]) => mockMergeMr(...args),
}));

import { GitLabProvider } from '../infra/gitlab/GitLabProvider.js';
import type { CommentResult, IssueCommentResult, PrReviewData } from '../infra/git/types.js';
import { createIssueSuccess } from './helpers/createIssueResult.js';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('GitLabProvider', () => {
  describe('checkCliStatus', () => {
    it('checkGlabCli() return the result as it is', () => {
      // Given
      const status = { available: true };
      mockCheckGlabCli.mockReturnValue(status);
      const provider = new GitLabProvider();

      // When
      const result = provider.checkCliStatus();

      // Then
      expect(mockCheckGlabCli).toHaveBeenCalledWith(process.cwd());
      expect(result).toBe(status);
    });

    it('If gab CLI is not available, return available: fose', () => {
      // Given
      mockCheckGlabCli.mockReturnValue({ available: false, error: 'glab is not installed' });
      const provider = new GitLabProvider();

      // When
      const result = provider.checkCliStatus();

      // Then
      expect(mockCheckGlabCli).toHaveBeenCalledWith(process.cwd());
      expect(result.available).toBe(false);
      if (result.available) throw new Error('Expected unavailable CLI');
      expect(result.error).toBe('glab is not installed');
    });

    it('If gabCLI is unspecified, return available: fose', () => {
      // Given
      mockCheckGlabCli.mockReturnValue({
        available: false,
        error: 'glab CLI is installed but not authenticated. Run `glab auth login` first.',
      });
      const provider = new GitLabProvider();

      // When
      const result = provider.checkCliStatus();

      // Then
      expect(mockCheckGlabCli).toHaveBeenCalledWith(process.cwd());
      expect(result.available).toBe(false);
      if (result.available) throw new Error('Expected unavailable CLI');
      expect(result.error).toContain('not authenticated');
    });

    it('cwd If you specify checkGlabCli Transfer as it is', () => {
      // Given
      const status = { available: true };
      mockCheckGlabCli.mockReturnValue(status);
      const provider = new GitLabProvider();

      // When
      const result = provider.checkCliStatus('/my/project');

      // Then
      expect(mockCheckGlabCli).toHaveBeenCalledWith('/my/project');
      expect(result).toBe(status);
    });

    it('When cwd is omitted, pass process.cwd () as a fallback', () => {
      // Given
      mockCheckGlabCli.mockReturnValue({ available: true });
      const provider = new GitLabProvider();

      // When
      provider.checkCliStatus();

      // Then
      expect(mockCheckGlabCli).toHaveBeenCalledWith(process.cwd());
    });
  });

  describe('fetchIssue', () => {
    it('Returns result tofetchIssuen, cwd)', () => {
      // Given
      const issue = { number: 42, title: 'Test issue', body: 'Body', labels: [], comments: [] };
      mockFetchIssue.mockReturnValue(issue);
      const provider = new GitLabProvider();

      // When
      const result = provider.fetchIssue(42);

      // Then
      expect(mockFetchIssue).toHaveBeenCalledWith(42, process.cwd());
      expect(result).toBe(issue);
    });

    it('cwd If you specify fetchIssue Transfer as it is', () => {
      // Given
      const issue = { number: 10, title: 'Issue', body: '', labels: [], comments: [] };
      mockFetchIssue.mockReturnValue(issue);
      const provider = new GitLabProvider();

      // When
      const result = provider.fetchIssue(10, '/worktree/clone');

      // Then
      expect(mockFetchIssue).toHaveBeenCalledWith(10, '/worktree/clone');
      expect(result).toBe(issue);
    });

    it('When cwd is omitted, pass process.cwd () as a fallback', () => {
      // Given
      const issue = { number: 20, title: 'Issue', body: '', labels: [], comments: [] };
      mockFetchIssue.mockReturnValue(issue);
      const provider = new GitLabProvider();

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
      const provider = new GitLabProvider();

      const result = provider.listOpenIssues();

      expect(mockListOpenIssues).toHaveBeenCalledWith(process.cwd());
      expect(result).toBe(issues);
    });

    it('cwd If you specify listOpenIssues Transfer as it is', () => {
      const issues = [
        { number: 586, title: 'Repo issue', labels: ['takt-managed'], updated_at: '2026-04-20T12:00:00Z' },
      ];
      mockListOpenIssues.mockReturnValue(issues);
      const provider = new GitLabProvider();

      const result = provider.listOpenIssues('/my/project');

      expect(mockListOpenIssues).toHaveBeenCalledWith('/my/project');
      expect(result).toBe(issues);
    });
  });

  describe('createIssue', () => {
    it('createIssue(opts) delegates and returns results', () => {
      // Given
      const opts = { title: 'New issue', body: 'Description' };
      const issueResult = createIssueSuccess(1, 'https://gitlab.com/org/repo/-/issues/1');
      mockCreateIssue.mockReturnValue(issueResult);
      const provider = new GitLabProvider();

      // When
      const result = provider.createIssue(opts);

      // Then
      expect(mockCreateIssue).toHaveBeenCalledWith(opts, process.cwd());
      expect(result).toBe(issueResult);
    });

    it('If label is included, leave the tops as they are', () => {
      // Given
      const opts = { title: 'Bug', body: 'Details', labels: ['bug', 'urgent'] };
      mockCreateIssue.mockReturnValue(createIssueSuccess(2, 'https://gitlab.com/org/repo/-/issues/2'));
      const provider = new GitLabProvider();

      // When
      provider.createIssue(opts);

      // Then
      expect(mockCreateIssue).toHaveBeenCalledWith(opts, process.cwd());
    });

    it('cwd If you specify createIssue Transfer as it is', () => {
      // Given
      const opts = { title: 'Issue', body: 'Body' };
      mockCreateIssue.mockReturnValue(createIssueSuccess(3, 'https://gitlab.com/org/repo/-/issues/3'));
      const provider = new GitLabProvider();

      // When
      provider.createIssue(opts, '/my/project');

      // Then
      expect(mockCreateIssue).toHaveBeenCalledWith(opts, '/my/project');
    });

    it('When cwd is omitted, pass process.cwd () as a fallback', () => {
      // Given
      const opts = { title: 'Issue', body: 'Body' };
      mockCreateIssue.mockReturnValue(createIssueSuccess(4, 'https://gitlab.com/org/repo/-/issues/4'));
      const provider = new GitLabProvider();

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
      const provider = new GitLabProvider();

      const result = provider.closeIssue(938, 'Compensation comment', '/project');

      expect(mockCloseIssue).toHaveBeenCalledWith(938, 'Compensation comment', '/project');
      expect(result).toBe(closeResult);
    });

    it('If failure occurs, leave the error result to the left', () => {
      mockCloseIssue.mockReturnValue({ success: false, error: 'close blocked' });
      const provider = new GitLabProvider();

      const result = provider.closeIssue(938, 'Compensation comment', '/project');

      expect(result).toEqual({ success: false, error: 'close blocked' });
    });

    it('When cwd is omitted, pass process.cwd () as a fallback', () => {
      mockCloseIssue.mockReturnValue({ success: true });
      const provider = new GitLabProvider();

      provider.closeIssue(938, 'Compensation comment');

      expect(mockCloseIssue).toHaveBeenCalledWith(938, 'Compensation comment', process.cwd());
    });
  });

  describe('fetchPrReviewComments', () => {
    it('fetchMrReviewComments(n, cwd) delegates and returns results', () => {
      // Given
      const prReview: PrReviewData = {
        number: 456,
        title: 'Fix bug',
        body: 'Description',
        url: 'https://gitlab.com/org/repo/-/merge_requests/456',
        headRefName: 'fix/bug',
        comments: [],
        reviews: [{ author: 'reviewer', body: 'Fix this' }],
        files: ['src/index.ts'],
      };
      mockFetchMrReviewComments.mockReturnValue(prReview);
      const provider = new GitLabProvider();

      // When
      const result = provider.fetchPrReviewComments(456);

      // Then
      expect(mockFetchMrReviewComments).toHaveBeenCalledWith(456, process.cwd());
      expect(result).toBe(prReview);
    });

    it('cwd If you specify fetchMrReviewComments Transfer as it is', () => {
      // Given
      const prReview: PrReviewData = {
        number: 100,
        title: 'MR',
        body: '',
        url: 'https://gitlab.com/org/repo/-/merge_requests/100',
        headRefName: 'feat/x',
        comments: [],
        reviews: [],
        files: [],
      };
      mockFetchMrReviewComments.mockReturnValue(prReview);
      const provider = new GitLabProvider();

      // When
      const result = provider.fetchPrReviewComments(100, '/worktree/clone');

      // Then
      expect(mockFetchMrReviewComments).toHaveBeenCalledWith(100, '/worktree/clone');
      expect(result).toBe(prReview);
    });

    it('When cwd is omitted, pass process.cwd () as a fallback', () => {
      // Given
      const prReview: PrReviewData = {
        number: 200,
        title: 'MR',
        body: '',
        url: 'https://gitlab.com/org/repo/-/merge_requests/200',
        headRefName: 'feat/y',
        comments: [],
        reviews: [],
        files: [],
      };
      mockFetchMrReviewComments.mockReturnValue(prReview);
      const provider = new GitLabProvider();

      // When
      provider.fetchPrReviewComments(200);

      // Then
      expect(mockFetchMrReviewComments).toHaveBeenCalledWith(200, process.cwd());
    });
  });

  describe('findExistingPr', () => {
    it('findExistingMr(branch, cwd) Contact Us MR return', () => {
      // Given
      const mr = { number: 10, url: 'https://gitlab.com/org/repo/-/merge_requests/10' };
      mockFindExistingMr.mockReturnValue(mr);
      const provider = new GitLabProvider();

      // When
      const result = provider.findExistingPr('feat/my-feature', '/project');

      // Then
      expect(mockFindExistingMr).toHaveBeenCalledWith('feat/my-feature', '/project');
      expect(result).toBe(mr);
    });

    it('If MR does not exist, return’undefined ’', () => {
      // Given
      mockFindExistingMr.mockReturnValue(undefined);
      const provider = new GitLabProvider();

      // When
      const result = provider.findExistingPr('feat/no-mr', '/project');

      // Then
      expect(result).toBeUndefined();
    });

    it('If cwd is specified, transfer it directly to findExistingMr', () => {
      // Given
      const mr = { number: 20, url: 'https://gitlab.com/org/repo/-/merge_requests/20' };
      mockFindExistingMr.mockReturnValue(mr);
      const provider = new GitLabProvider();

      // When
      const result = provider.findExistingPr('feat/branch', '/worktree/clone');

      // Then
      expect(mockFindExistingMr).toHaveBeenCalledWith('feat/branch', '/worktree/clone');
      expect(result).toBe(mr);
    });

    it('When cwd is omitted, pass process.cwd () as a fallback', () => {
      // Given
      mockFindExistingMr.mockReturnValue(undefined);
      const provider = new GitLabProvider();

      // When
      provider.findExistingPr('feat/branch');

      // Then
      expect(mockFindExistingMr).toHaveBeenCalledWith('feat/branch', process.cwd());
    });
  });

  describe('createPullRequest', () => {
    it('createMergeRequest(opts, cwd) delegates and returns results', () => {
      // Given
      const opts = { branch: 'feat/new', title: 'My MR', body: 'MR body', draft: false };
      const mrResult = { success: true, url: 'https://gitlab.com/org/repo/-/merge_requests/5' };
      mockCreateMergeRequest.mockReturnValue(mrResult);
      const provider = new GitLabProvider();

      // When
      const result = provider.createPullRequest(opts, '/project');

      // Then
      expect(mockCreateMergeRequest).toHaveBeenCalledWith(opts, '/project');
      expect(result).toBe(mrResult);
    });

    it('draft: If true, leave the opts as it is', () => {
      // Given
      const opts = { branch: 'feat/draft', title: 'Draft MR', body: 'body', draft: true };
      mockCreateMergeRequest.mockReturnValue({ success: true, url: 'https://gitlab.com/org/repo/-/merge_requests/6' });
      const provider = new GitLabProvider();

      // When
      provider.createPullRequest(opts, '/project');

      // Then
      expect(mockCreateMergeRequest).toHaveBeenCalledWith(expect.objectContaining({ draft: true }), '/project');
    });

    it('If cwd is specified, transfer it directly to createMergeRequest', () => {
      // Given
      const opts = { branch: 'feat/x', title: 'MR', body: 'body', draft: false };
      mockCreateMergeRequest.mockReturnValue({ success: true, url: 'https://gitlab.com/org/repo/-/merge_requests/7' });
      const provider = new GitLabProvider();

      // When
      provider.createPullRequest(opts, '/worktree/clone');

      // Then
      expect(mockCreateMergeRequest).toHaveBeenCalledWith(opts, '/worktree/clone');
    });

    it('When cwd is omitted, pass process.cwd () as a fallback', () => {
      // Given
      const opts = { branch: 'feat/y', title: 'MR', body: 'body', draft: false };
      mockCreateMergeRequest.mockReturnValue({ success: true, url: 'https://gitlab.com/org/repo/-/merge_requests/8' });
      const provider = new GitLabProvider();

      // When
      provider.createPullRequest(opts);

      // Then
      expect(mockCreateMergeRequest).toHaveBeenCalledWith(opts, process.cwd());
    });
  });

  describe('commentOnPr', () => {
    it('commentOnMr(mrNumber, body, cwd) Contact Us CommentResult return', () => {
      // Given
      const commentResult: CommentResult = { success: true };
      mockCommentOnMr.mockReturnValue(commentResult);
      const provider = new GitLabProvider();

      // When
      const result = provider.commentOnPr(42, 'Updated!', '/project');

      // Then
      expect(mockCommentOnMr).toHaveBeenCalledWith(42, 'Updated!', '/project');
      expect(result).toBe(commentResult);
    });

    it('If comment fails, leave the error result to the left', () => {
      // Given
      const commentResult: CommentResult = { success: false, error: 'Permission denied' };
      mockCommentOnMr.mockReturnValue(commentResult);
      const provider = new GitLabProvider();

      // When
      const result = provider.commentOnPr(42, 'comment', '/project');

      // Then
      expect(result.success).toBe(false);
      expect(result.error).toBe('Permission denied');
    });

    it('cwd If you specify commentOnMr Transfer as it is', () => {
      // Given
      const commentResult: CommentResult = { success: true };
      mockCommentOnMr.mockReturnValue(commentResult);
      const provider = new GitLabProvider();

      // When
      provider.commentOnPr(10, 'body', '/worktree/clone');

      // Then
      expect(mockCommentOnMr).toHaveBeenCalledWith(10, 'body', '/worktree/clone');
    });

    it('When cwd is omitted, pass process.cwd () as a fallback', () => {
      // Given
      const commentResult: CommentResult = { success: true };
      mockCommentOnMr.mockReturnValue(commentResult);
      const provider = new GitLabProvider();

      // When
      provider.commentOnPr(10, 'body');

      // Then
      expect(mockCommentOnMr).toHaveBeenCalledWith(10, 'body', process.cwd());
    });
  });

  describe('commentOnIssue', () => {
    it('commentOnIssue(issueNumber, body, cwd) delegates and returns results', () => {
      const commentResult: IssueCommentResult = { success: true };
      mockCommentOnIssue.mockReturnValue(commentResult);
      const provider = new GitLabProvider();

      const result = provider.commentOnIssue(999, 'Created an execution issue: #999', '/project');

      expect(mockCommentOnIssue).toHaveBeenCalledWith(999, 'Created an execution issue: #999', '/project');
      expect(result).toEqual(commentResult);
    });

    it('If you post a comment, you’re going to return the result with a reason', () => {
      const commentResult: IssueCommentResult = { success: false, error: 'Permission denied' };
      mockCommentOnIssue.mockReturnValue(commentResult);
      const provider = new GitLabProvider();

      const result = provider.commentOnIssue(999, 'comment', '/project');

      expect(result).toEqual(commentResult);
    });

    it('cwd When omitted commentOnIssue  process.cwd() Passing', () => {
      mockCommentOnIssue.mockReturnValue({ success: true });
      const provider = new GitLabProvider();

      provider.commentOnIssue(999, 'body');

      expect(mockCommentOnIssue).toHaveBeenCalledWith(999, 'body', process.cwd());
    });
  });

  describe('mergePr', () => {
    it.each(['squash', 'merge', 'rebase'] as const)('Unsupported%s ignore and reject', (method) => {
      expect(new GitLabProvider().mergePr(42, '/project', method)).toMatchObject({ success: false });
      expect(mockMergeMr).not.toHaveBeenCalled();
    });
    it('Unrecognized heds are denied', () => {
      expect(new GitLabProvider().mergePr(42, '/project', undefined, 'a'.repeat(40))).toMatchObject({ success: false });
      expect(mockMergeMr).not.toHaveBeenCalled();
    });
    it('mergeMr(prNumber, cwd) Contact Us MergeResult return', () => {
      mockMergeMr.mockReturnValue({ success: true });
      const provider = new GitLabProvider();

      const result = provider.mergePr(42, '/project');

      expect(mockMergeMr).toHaveBeenCalledWith(42, '/project');
      expect(result).toEqual({ success: true });
    });

    it('If failure occurs, leave the error result to the left', () => {
      mockMergeMr.mockReturnValue({ success: false, error: 'merge blocked' });
      const provider = new GitLabProvider();

      const result = provider.mergePr(42, '/project');

      expect(result).toEqual({ success: false, error: 'merge blocked' });
    });

    it('When cwd is omitted, pass process.cwd () as a fallback', () => {
      mockMergeMr.mockReturnValue({ success: true });
      const provider = new GitLabProvider();

      provider.mergePr(42);

      expect(mockMergeMr).toHaveBeenCalledWith(42, process.cwd());
    });
  });

  describe('closePr', () => {
    it('closeMr(prNumber, cwd) delegates and returns results', () => {
      mockCloseMr.mockReturnValue({ success: true });
      const provider = new GitLabProvider() as unknown as {
        closePr(prNumber: number, cwd?: string): { success: boolean; error?: string };
      };

      const result = provider.closePr(42, '/project');

      expect(mockCloseMr).toHaveBeenCalledWith(42, '/project');
      expect(result).toEqual({ success: true });
    });

    it('If failure occurs, leave the error result to the left', () => {
      mockCloseMr.mockReturnValue({ success: false, error: 'close blocked' });
      const provider = new GitLabProvider() as unknown as {
        closePr(prNumber: number, cwd?: string): { success: boolean; error?: string };
      };

      const result = provider.closePr(42, '/project');

      expect(result).toEqual({ success: false, error: 'close blocked' });
    });

    it('When cwd is omitted, pass process.cwd () as a fallback', () => {
      mockCloseMr.mockReturnValue({ success: true });
      const provider = new GitLabProvider() as unknown as {
        closePr(prNumber: number, cwd?: string): { success: boolean; error?: string };
      };

      provider.closePr(42);

      expect(mockCloseMr).toHaveBeenCalledWith(42, process.cwd());
    });
  });
});
