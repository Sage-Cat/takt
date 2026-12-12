/**
 * Tests for resolveIssueTask in git/index.ts
 *
 * ARCH-003: resolveIssueTask was inlined into git/index.ts.
 * It uses getGitProvider() internally instead of accepting a callback.
 * Tests mock getGitProvider via vi.mock of the detect module and provider classes.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockExecFileSync = vi.fn();
vi.mock('node:child_process', () => ({
  execFileSync: (...args: unknown[]) => mockExecFileSync(...args),
}));

vi.mock('../shared/utils/index.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  createLogger: () => ({
    info: vi.fn(),
    debug: vi.fn(),
    error: vi.fn(),
  }),
  getErrorMessage: (e: unknown) => String(e),
}));

// Mock config resolution to avoid file system access
vi.mock('../infra/config/resolveConfigValue.js', () => ({
  resolveConfigValue: () => undefined,
}));

// Mock detect to control which provider is returned
vi.mock('../infra/git/detect.js', () => ({
  detectVcsProvider: vi.fn().mockReturnValue('github'),
  VCS_PROVIDER_TYPES: ['github', 'gitlab'] as const,
}));

let resolveIssueTask: typeof import('../infra/git/index.js').resolveIssueTask;

beforeEach(async () => {
  vi.clearAllMocks();
  vi.resetModules();
  const mod = await import('../infra/git/index.js');
  resolveIssueTask = mod.resolveIssueTask;
});

describe('resolveIssueTask (inlined in git/index.ts)', () => {
  it('Resolving issue reference getGitProvider() Get providers via', () => {
    // Given: gh auth status succeeds, gh issue view returns issue data
    mockExecFileSync
      .mockReturnValueOnce('') // gh auth status
      .mockReturnValueOnce(JSON.stringify({
        number: 42,
        title: 'Test Issue',
        body: 'Body text',
        labels: [],
        comments: [],
      }));

    // When
    const result = resolveIssueTask('#42');

    // Then
    expect(result).toContain('#42');
    expect(result).toContain('Test Issue');
  });

  it('Slow error if CLI is not available', () => {
    // Given: gh auth status fails, gh --version also fails
    mockExecFileSync
      .mockImplementationOnce(() => { throw new Error('not logged in'); })
      .mockImplementationOnce(() => { throw new Error('command not found'); });

    // When / Then
    expect(() => resolveIssueTask('#10')).toThrow();
  });

  it('Returns non-system string without calling the provider', () => {
    // When
    const result = resolveIssueTask('Fix the bug');

    // Then
    expect(result).toBe('Fix the bug');
    // No execFileSync calls for provider operations
    expect(mockExecFileSync).not.toHaveBeenCalled();
  });

  it('Resolve multiple Ish-references', () => {
    // Given
    mockExecFileSync
      .mockReturnValueOnce('') // gh auth status
      .mockReturnValueOnce(JSON.stringify({
        number: 1,
        title: 'First issue',
        body: 'Body 1',
        labels: [],
        comments: [],
      }))
      .mockReturnValueOnce(JSON.stringify({
        number: 2,
        title: 'Second issue',
        body: 'Body 2',
        labels: [],
        comments: [],
      }));

    // When
    const result = resolveIssueTask('#1 #2');

    // Then
    expect(result).toContain('Issue #1');
    expect(result).toContain('Issue #2');
    expect(result).toContain('---');
  });

  describe('Cwd parameter transport', () => {
    it('cwd If you specify checkCliStatus  fetchIssue  cwd Passed', () => {
      // Given
      mockExecFileSync
        .mockReturnValueOnce('') // gh auth status
        .mockReturnValueOnce(JSON.stringify({
          number: 42,
          title: 'Test Issue',
          body: 'Body text',
          labels: [],
          comments: [],
        }));

      // When
      const result = resolveIssueTask('#42', '/worktree/clone');

      // Then
      expect(result).toContain('Test Issue');
      const authCall = mockExecFileSync.mock.calls[0];
      expect(authCall).toBeDefined();
      expect(authCall![0]).toBe('gh');
      expect(authCall![1]).toEqual(['auth', 'status']);
      expect(authCall![2]).toEqual(expect.objectContaining({ cwd: '/worktree/clone' }));
      const issueCall = mockExecFileSync.mock.calls[1];
      expect(issueCall).toBeDefined();
      expect(issueCall![0]).toBe('gh');
      expect(issueCall![1]).toEqual([
        'issue',
        'view',
        '42',
        '--json',
        'number,title,body,labels,comments',
      ]);
      expect(issueCall![2]).toEqual(expect.objectContaining({ cwd: '/worktree/clone' }));
    });

    it('If cwd is omitted, leave it to the provider’s fallback', () => {
      // Given
      mockExecFileSync
        .mockReturnValueOnce('') // gh auth status
        .mockReturnValueOnce(JSON.stringify({
          number: 10,
          title: 'Issue',
          body: 'Body',
          labels: [],
          comments: [],
        }));

      // When
      const result = resolveIssueTask('#10');

      // It's not going to work.
      expect(result).toContain('Issue');
    });

    it('A non-system string does not call a provider when passing cwd', () => {
      // When
      const result = resolveIssueTask('Fix the bug', '/worktree/clone');

      // Then
      expect(result).toBe('Fix the bug');
      expect(mockExecFileSync).not.toHaveBeenCalled();
    });
  });
});
