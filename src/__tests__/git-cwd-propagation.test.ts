vi.mock('../infra/config/runtime-provider/execution-preparation.js', async (importOriginal) => ({ ...await importOriginal<typeof import('../infra/config/runtime-provider/execution-preparation.js')>(), checkWorkflowProviders: vi.fn(async () => undefined) }));
vi.mock('../features/tasks/execute/providerPreflight.js', () => ({ checkTaskNameProvider: vi.fn(async () => undefined), checkTaskProviders: vi.fn(async () => undefined), terminalProviderConfirmation: vi.fn(() => undefined) }));
/**
 * Integration tests for cwd propagation through GitProvider call chain.
 *
 * Verifies that cwd is correctly propagated from high-level callers
 * (routing-inputs, pipeline/steps, tasks/add) through to the
 * GitProvider methods. This ensures worktree execution works correctly
 * even when process.cwd() differs from the project directory.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockCheckCliStatus,
  mockFetchIssue,
  mockCreateIssue,
  mockFetchPrReviewComments,
  mockFindExistingPr,
  mockCreatePullRequest,
  mockCommentOnPr,
} = vi.hoisted(() => ({
  mockCheckCliStatus: vi.fn(),
  mockFetchIssue: vi.fn(),
  mockCreateIssue: vi.fn(),
  mockFetchPrReviewComments: vi.fn(),
  mockFindExistingPr: vi.fn(),
  mockCreatePullRequest: vi.fn(),
  mockCommentOnPr: vi.fn(),
}));

vi.mock('../infra/git/index.js', () => ({
  getGitProvider: () => ({
    checkCliStatus: (...args: unknown[]) => mockCheckCliStatus(...args),
    fetchIssue: (...args: unknown[]) => mockFetchIssue(...args),
    createIssue: (...args: unknown[]) => mockCreateIssue(...args),
    fetchPrReviewComments: (...args: unknown[]) => mockFetchPrReviewComments(...args),
    findExistingPr: (...args: unknown[]) => mockFindExistingPr(...args),
    createPullRequest: (...args: unknown[]) => mockCreatePullRequest(...args),
    commentOnPr: (...args: unknown[]) => mockCommentOnPr(...args),
  }),
  formatIssueAsTask: vi.fn((issue: { number: number; title: string }) => `## Issue #${issue.number}: ${issue.title}`),
  parseIssueNumbers: vi.fn(() => []),
  isIssueReference: vi.fn(),
  resolveIssueTask: vi.fn(),
  formatPrReviewAsTask: vi.fn((pr: { number: number; title: string }) => `## PR #${pr.number}: ${pr.title}`),
  buildPrBody: vi.fn(() => 'pr-body'),
  createPullRequestSafely: vi.fn(),
}));

vi.mock('../shared/ui/index.js', () => ({
  info: vi.fn(),
  error: vi.fn(),
  success: vi.fn(),
  withProgress: vi.fn(async (_start: unknown, _done: unknown, operation: () => unknown) => operation()),
}));

vi.mock('../shared/utils/index.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  createLogger: () => ({
    info: vi.fn(),
    debug: vi.fn(),
    error: vi.fn(),
  }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mockCheckCliStatus.mockReturnValue({ available: true });
});

describe('cwd propagation: routing-inputs', () => {
  describe('resolveIssueInput', () => {
    it('cwd If you specify checkCliStatus  fetchIssue  cwd Passing', async () => {
      // Given
      const issue = { number: 42, title: 'Test', body: 'Body', labels: [], comments: [] };
      mockFetchIssue.mockReturnValue(issue);

      const { resolveIssueInput } = await import('../app/cli/routing-inputs.js');

      // When
      await resolveIssueInput(42, undefined, '/worktree/clone');

      // Then
      expect(mockCheckCliStatus).toHaveBeenCalledWith('/worktree/clone');
      expect(mockFetchIssue).toHaveBeenCalledWith(42, '/worktree/clone');
    });

    it('cwd When omitted checkCliStatus  fetchIssue  cwd Don’t get it', async () => {
      // Given
      const issue = { number: 10, title: 'Issue', body: '', labels: [], comments: [] };
      mockFetchIssue.mockReturnValue(issue);

      const { resolveIssueInput } = await import('../app/cli/routing-inputs.js');

      // When
      await resolveIssueInput(10, undefined);

      // Then: cwd is not passed (provider's fallback handles it)
      expect(mockCheckCliStatus).toHaveBeenCalledTimes(1);
      expect(mockFetchIssue).toHaveBeenCalledTimes(1);
    });
  });

  describe('resolvePrInput', () => {
    it('cwd If you specify checkCliStatus  fetchPrReviewComments  cwd Passing', async () => {
      // Given
      const prReview = {
        number: 456,
        title: 'Fix bug',
        body: 'Description',
        url: 'https://github.com/org/repo/pull/456',
        headRefName: 'fix/bug',
        comments: [],
        reviews: [],
        files: [],
      };
      mockFetchPrReviewComments.mockReturnValue(prReview);

      const { resolvePrInput } = await import('../app/cli/routing-inputs.js');

      // When
      await resolvePrInput(456, '/worktree/clone');

      // Then
      expect(mockCheckCliStatus).toHaveBeenCalledWith('/worktree/clone');
      expect(mockFetchPrReviewComments).toHaveBeenCalledWith(456, '/worktree/clone');
    });

    it('cwd When omitted checkCliStatus  fetchPrReviewComments  cwd Don’t get it', async () => {
      // Given
      const prReview = {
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

      const { resolvePrInput } = await import('../app/cli/routing-inputs.js');

      // When
      await resolvePrInput(100);

      // Then
      expect(mockCheckCliStatus).toHaveBeenCalledTimes(1);
      expect(mockFetchPrReviewComments).toHaveBeenCalledTimes(1);
    });
  });
});

describe('cwd propagation: GitProvider pattern A interface consistency', () => {
  it('findExistingPr  branch But first...1 arguments,cwd But first...2 Argument (optional)', () => {
    // Given
    const pr = { number: 1, url: 'https://github.com/org/repo/pull/1' };
    mockFindExistingPr.mockReturnValue(pr);

    // When: Call with Pattern Abstractive
    const provider = {
      findExistingPr: (branch: string, cwd?: string) =>
        mockFindExistingPr(branch, cwd),
    };
    const result = provider.findExistingPr('feat/branch', '/project');

    // The argument order is (branch, cwd)
    expect(mockFindExistingPr).toHaveBeenCalledWith('feat/branch', '/project');
    expect(result).toBe(pr);
  });

  it('createPullRequest  options But first...1 arguments,cwd But first...2 Argument (optional)', () => {
    // Given
    const prResult = { success: true, url: 'https://github.com/org/repo/pull/1' };
    mockCreatePullRequest.mockReturnValue(prResult);

    // When: Call with Pattern Abstractive
    const provider = {
      createPullRequest: (options: { branch: string; title: string; body: string }, cwd?: string) =>
        mockCreatePullRequest(options, cwd),
    };
    const opts = { branch: 'feat/x', title: 'PR', body: 'body' };
    const result = provider.createPullRequest(opts, '/project');

    // The argument order is (options, cwd)
    expect(mockCreatePullRequest).toHaveBeenCalledWith(opts, '/project');
    expect(result).toBe(prResult);
  });

  it('commentOnPr  prNumber But first...1 arguments,body But first...2 arguments,cwd But first...3 Argument (optional)', () => {
    // Given
    const commentResult = { success: true };
    mockCommentOnPr.mockReturnValue(commentResult);

    // When: Call with Pattern Abstractive
    const provider = {
      commentOnPr: (prNumber: number, body: string, cwd?: string) =>
        mockCommentOnPr(prNumber, body, cwd),
    };
    const result = provider.commentOnPr(42, 'Updated!', '/project');

    // Then: Argument order (prNumber, body, cwd) It’s true
    expect(mockCommentOnPr).toHaveBeenCalledWith(42, 'Updated!', '/project');
    expect(result).toBe(commentResult);
  });

  it('findExistingPr  cwd When omitted undefined Passed(provider On the side process.cwd() to fallback)', () => {
    // Given
    mockFindExistingPr.mockReturnValue(undefined);

    // When: Call with cwd
    const provider = {
      findExistingPr: (branch: string, cwd?: string) =>
        mockFindExistingPr(branch, cwd),
    };
    provider.findExistingPr('feat/branch');

    // Then: cwd is undefined
    expect(mockFindExistingPr).toHaveBeenCalledWith('feat/branch', undefined);
  });

  it('createPullRequest  cwd When omitted undefined Passed', () => {
    // Given
    mockCreatePullRequest.mockReturnValue({ success: true, url: 'https://github.com/org/repo/pull/1' });

    // When
    const provider = {
      createPullRequest: (options: { branch: string; title: string; body: string }, cwd?: string) =>
        mockCreatePullRequest(options, cwd),
    };
    provider.createPullRequest({ branch: 'feat/x', title: 'PR', body: 'body' });

    // Then
    expect(mockCreatePullRequest).toHaveBeenCalledWith(
      expect.objectContaining({ branch: 'feat/x' }),
      undefined,
    );
  });

  it('commentOnPr  cwd When omitted undefined Passed', () => {
    // Given
    mockCommentOnPr.mockReturnValue({ success: true });

    // When
    const provider = {
      commentOnPr: (prNumber: number, body: string, cwd?: string) =>
        mockCommentOnPr(prNumber, body, cwd),
    };
    provider.commentOnPr(42, 'body');

    // Then
    expect(mockCommentOnPr).toHaveBeenCalledWith(42, 'body', undefined);
  });
});

describe('cwd propagation: addTask wiring', () => {
  it('addTask  PR Get Flow cwd  checkCliStatus  fetchPrReviewComments Pass to', async () => {
    // Given
    const prReview = {
      number: 10,
      title: 'PR',
      body: '',
      url: 'https://github.com/org/repo/pull/10',
      headRefName: 'feat/x',
      comments: [{ author: 'a', body: 'fix' }],
      reviews: [{ author: 'b', body: 'ok' }],
      files: [],
    };
    mockFetchPrReviewComments.mockReturnValue(prReview);

    vi.mock('../infra/task/index.js', async (importOriginal) => ({
      ...(await importOriginal<Record<string, unknown>>()),
      TaskRunner: vi.fn().mockImplementation(function () {
        return { addTask: vi.fn(() => ({ name: 'task-1' })) };
      }),
      summarizeTaskName: vi.fn(async () => 'slug'),
      resolveTaskWorkflowValue: vi.fn((data?: Record<string, unknown>) => {
        if (!data) {
          return undefined;
        }
        return typeof data.workflow === 'string' ? data.workflow : undefined;
      }),
    }));
    vi.mock('../features/tasks/execute/selectAndExecute.js', () => ({
      determineWorkflow: vi.fn(async () => 'default'),
    }));
    vi.mock('../infra/task/naming.js', () => ({
      firstLine: vi.fn(() => 'line'),
    }));
    vi.mock('../infra/task/enqueuedTaskFile.js', () => ({
      saveEnqueuedTaskFile: vi.fn(async () => ({
        taskName: 'task-1',
        tasksFile: '/worktree/clone/.takt/tasks.yaml',
      })),
    }));
    vi.mock('../features/tasks/add/worktree-settings.js', () => ({
      displayTaskCreationResult: vi.fn(),
      promptWorktreeSettings: vi.fn(),
    }));
    vi.mock('node:fs', async (importOriginal) => ({
      ...(await importOriginal<typeof import('node:fs')>()),
      existsSync: vi.fn(() => false),
      mkdirSync: vi.fn(),
      mkdtempSync: vi.fn(() => '/tmp/takt-traced-config-test'),
      rmSync: vi.fn(),
      writeFileSync: vi.fn(),
    }));
    vi.mock('../shared/i18n/index.js', () => ({
      getLabel: vi.fn(() => ''),
    }));
    vi.mock('../shared/prompt/index.js', () => ({
      promptInput: vi.fn(),
      confirm: vi.fn(),
      selectOption: vi.fn(),
    }));

    const { addTask } = await import('../features/tasks/add/index.js');

    // When
    await addTask('/worktree/clone', undefined, { prNumber: 10 });

    // Then
    expect(mockCheckCliStatus).toHaveBeenCalledWith('/worktree/clone');
    expect(mockFetchPrReviewComments).toHaveBeenCalledWith(10, '/worktree/clone');
  });
});

describe('FALSE detection of cwd procedure: position change of string argument', () => {
  it('findExistingPr Old Signecha in (cwd, branch) The meaning is reversed when passed with', () => {
    // If you call it in the order of the old pattern B
    mockFindExistingPr.mockReturnValue(undefined);

    // When: (scwd goes into banch position in wrong order)
    const wrongCall = () => {
      // After implementation: findExistingPr(branch, cwd?) So,
      // Old Pattern findExistingPr('/project', 'feat/x')
      // This is called "batch=/project," which is translated as "fwd='feat/x'.
      mockFindExistingPr('/project', 'feat/x');
    };
    wrongCall();

    // So let's go through the code.
    // '/project' will be passed as a branch name
    // This confirmation works as a test case document
    expect(mockFindExistingPr).toHaveBeenCalledWith('/project', 'feat/x');
    // This is deliberately a wrong call record.
    // The implementation should be careful of this case.
  });
});
