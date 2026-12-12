/**
 * Tests for git provider factory (getGitProvider / initGitProvider)
 *
 * Tests the factory logic including:
 * - initGitProvider with explicit vcs_provider config
 * - Auto-detection fallback when config is not set
 * - Singleton behavior and cache invalidation on provider type change
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockDetectVcsProvider, mockResolveConfigValue, MockGitHubProvider, MockGitLabProvider } = vi.hoisted(() => ({
  mockDetectVcsProvider: vi.fn(),
  mockResolveConfigValue: vi.fn(),
  MockGitHubProvider: vi.fn().mockImplementation(function () {
    return {
      _type: 'github',
      checkCliStatus: vi.fn(),
      fetchIssue: vi.fn(),
      createIssue: vi.fn(),
      fetchPrReviewComments: vi.fn(),
      findExistingPr: vi.fn(),
      createPullRequest: vi.fn(),
      commentOnPr: vi.fn(),
      commentOnIssue: vi.fn(),
    };
  }),
  MockGitLabProvider: vi.fn().mockImplementation(function () {
    return {
      _type: 'gitlab',
      checkCliStatus: vi.fn(),
      fetchIssue: vi.fn(),
      createIssue: vi.fn(),
      fetchPrReviewComments: vi.fn(),
      findExistingPr: vi.fn(),
      createPullRequest: vi.fn(),
      commentOnPr: vi.fn(),
      commentOnIssue: vi.fn(),
    };
  }),
}));

vi.mock('../infra/git/detect.js', () => ({
  detectVcsProvider: (...args: unknown[]) => mockDetectVcsProvider(...args),
}));

vi.mock('../infra/config/resolveConfigValue.js', () => ({
  resolveConfigValue: (...args: unknown[]) => mockResolveConfigValue(...args),
}));

vi.mock('../infra/github/GitHubProvider.js', () => ({
  GitHubProvider: MockGitHubProvider,
}));

vi.mock('../infra/gitlab/index.js', () => ({
  GitLabProvider: MockGitLabProvider,
}));

let getGitProvider: typeof import('../infra/git/index.js').getGitProvider;
let initGitProvider: typeof import('../infra/git/index.js').initGitProvider;
let createPullRequestSafely: typeof import('../infra/git/index.js').createPullRequestSafely;
let resolveIssueTask: typeof import('../infra/git/index.js').resolveIssueTask;

beforeEach(async () => {
  vi.clearAllMocks();
  vi.resetModules();
  const mod = await import('../infra/git/index.js');
  getGitProvider = mod.getGitProvider;
  initGitProvider = mod.initGitProvider;
  createPullRequestSafely = mod.createPullRequestSafely;
  resolveIssueTask = mod.resolveIssueTask;
});

describe('getGitProvider', () => {
  it('initGitProvider In case of uncalled call, automatic detection GitHub I’ll return the provider', () => {
    // Given
    mockDetectVcsProvider.mockReturnValue('github');

    // When
    const provider = getGitProvider();

    // Then
    expect((provider as unknown as { _type: string })._type).toBe('github');
    expect(MockGitHubProvider).toHaveBeenCalledTimes(1);
  });

  it('initGitProvider Uncalled, automatic detection GitLab In the case,GitLab I’ll return the provider', () => {
    // Given
    mockDetectVcsProvider.mockReturnValue('gitlab');

    // When
    const provider = getGitProvider();

    // Then
    expect((provider as unknown as { _type: string })._type).toBe('gitlab');
    expect(MockGitLabProvider).toHaveBeenCalledTimes(1);
  });

  it('If autodetect is not defined, fall back to GitHub', () => {
    // Given
    mockDetectVcsProvider.mockReturnValue(undefined);

    // When
    const provider = getGitProvider();

    // Then
    expect((provider as unknown as { _type: string })._type).toBe('github');
  });

  it('Singleton returns the same instance every call)', () => {
    // Given
    mockDetectVcsProvider.mockReturnValue('github');

    // When
    const provider1 = getGitProvider();
    const provider2 = getGitProvider();

    // Then
    expect(provider1).toBe(provider2);
    expect(MockGitHubProvider).toHaveBeenCalledTimes(1);
  });
});

describe('initGitProvider', () => {
  it('Settings vcsProvider: gitlab if specified GitLab Generating provider', () => {
    // Given
    mockResolveConfigValue.mockReturnValue('gitlab');

    // When
    initGitProvider('/project');
    const provider = getGitProvider();

    // Then
    expect((provider as unknown as { _type: string })._type).toBe('gitlab');
    expect(mockResolveConfigValue).toHaveBeenCalledWith('/project', 'vcsProvider');
  });

  it('Settings vcsProvider: github if specified GitHub Generating provider', () => {
    // Given
    mockResolveConfigValue.mockReturnValue('github');

    // When
    initGitProvider('/project');
    const provider = getGitProvider();

    // Then
    expect((provider as unknown as { _type: string })._type).toBe('github');
  });

  it('Fall back to autodetection if configuration is not specified', () => {
    // Given
    mockResolveConfigValue.mockReturnValue(undefined);
    mockDetectVcsProvider.mockReturnValue('gitlab');

    // When
    initGitProvider('/project');
    const provider = getGitProvider();

    // Then
    expect((provider as unknown as { _type: string })._type).toBe('gitlab');
    expect(mockDetectVcsProvider).toHaveBeenCalledWith('/project');
  });

  it('Settings take priority over autodetection', () => {
    // Given
    mockResolveConfigValue.mockReturnValue('github');
    mockDetectVcsProvider.mockReturnValue('gitlab');

    // When
    initGitProvider('/project');
    const provider = getGitProvider();

    // Then
    expect((provider as unknown as { _type: string })._type).toBe('github');
    expect(mockDetectVcsProvider).not.toHaveBeenCalled();
  });

  it('If not defined, fall back to GitHub', () => {
    // Given
    mockResolveConfigValue.mockReturnValue(undefined);
    mockDetectVcsProvider.mockReturnValue(undefined);

    // When
    initGitProvider('/project');
    const provider = getGitProvider();

    // Then
    expect((provider as unknown as { _type: string })._type).toBe('github');
  });

  it('Do not play instance when calling again with the same provider type', () => {
    // Given
    mockResolveConfigValue.mockReturnValue('gitlab');

    // When
    initGitProvider('/project');
    const provider1 = getGitProvider();
    initGitProvider('/project');
    const provider2 = getGitProvider();

    // Then
    expect(provider1).toBe(provider2);
    expect(MockGitLabProvider).toHaveBeenCalledTimes(1);
  });

  it('Re generation instance if server type changes', () => {
    // Given
    mockResolveConfigValue.mockReturnValueOnce('github').mockReturnValueOnce('gitlab');

    // When
    initGitProvider('/project');
    const provider1 = getGitProvider();
    initGitProvider('/project');
    const provider2 = getGitProvider();

    // Then
    expect(provider1).not.toBe(provider2);
    expect((provider1 as unknown as { _type: string })._type).toBe('github');
    expect((provider2 as unknown as { _type: string })._type).toBe('gitlab');
  });
});

describe('createPullRequestSafely', () => {
  it('createPullRequest regulate failure results even if throwing exceptions', () => {
    mockDetectVcsProvider.mockReturnValue('github');
    const gitProvider = getGitProvider();
    const createPullRequestMock = vi.mocked(gitProvider.createPullRequest);
    createPullRequestMock.mockImplementation(() => {
      throw new Error('boom');
    });

    const result = createPullRequestSafely(gitProvider, {
      branch: 'feature/test',
      title: 'Test',
      body: 'Body',
    }, '/project');

    expect(result).toEqual({
      success: false,
      error: 'boom',
    });
  });

  it('cwd If you specify createPullRequest Transfer as it is', () => {
    mockDetectVcsProvider.mockReturnValue('github');
    const gitProvider = getGitProvider();
    const createPullRequestMock = vi.mocked(gitProvider.createPullRequest);
    createPullRequestMock.mockReturnValue({ success: true, url: 'https://github.com/org/repo/pull/1' });

    const opts = { branch: 'feat/test', title: 'Test', body: 'Body' };
    createPullRequestSafely(gitProvider, opts, '/worktree/clone');

    expect(createPullRequestMock).toHaveBeenCalledWith(opts, '/worktree/clone');
  });

  it('cwd And when you’re out of time createPullRequest Calling correctly', () => {
    mockDetectVcsProvider.mockReturnValue('github');
    const gitProvider = getGitProvider();
    const createPullRequestMock = vi.mocked(gitProvider.createPullRequest);
    createPullRequestMock.mockReturnValue({ success: true, url: 'https://github.com/org/repo/pull/2' });

    const opts = { branch: 'feat/test', title: 'Test', body: 'Body' };
    const result = createPullRequestSafely(gitProvider, opts);

    expect(result.success).toBe(true);
    expect(createPullRequestMock).toHaveBeenCalledWith(opts, undefined);
  });
});

describe('resolveIssueTask with cwd', () => {
  it('cwd If you specify checkCliStatus  fetchIssue  cwd Passing', () => {
    mockDetectVcsProvider.mockReturnValue('github');
    const gitProvider = getGitProvider();
    const checkCliStatusMock = vi.mocked(gitProvider.checkCliStatus);
    const fetchIssueMock = vi.mocked(gitProvider.fetchIssue);

    checkCliStatusMock.mockReturnValue({ available: true });
    fetchIssueMock.mockReturnValue({
      number: 42,
      title: 'Test Issue',
      body: 'Body',
      labels: [],
      comments: [],
    });

    // resolveIssueTask is a module-level function using getGitProvider()
    // After implementation, it should accept cwd? and pass to provider methods
    const mod = { resolveIssueTask } as { resolveIssueTask: (task: string, cwd?: string) => string };
    const result = mod.resolveIssueTask('#42', '/worktree/clone');

    expect(checkCliStatusMock).toHaveBeenCalledWith('/worktree/clone');
    expect(fetchIssueMock).toHaveBeenCalledWith(42, '/worktree/clone');
    expect(result).toContain('Test Issue');
  });
});
