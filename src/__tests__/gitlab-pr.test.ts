/**
 * Tests for gitlab/pr module
 *
 * Tests MR operations via glab CLI mock, mirroring github-pr.test.ts pattern.
 * AI-AP-001: notes/discussions fetching now uses pagination.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as gitlabPrModule from '../infra/gitlab/pr.js';

const mockExecFileSync = vi.fn();
const { mockCheckGlabCli } = vi.hoisted(() => ({
  mockCheckGlabCli: vi.fn().mockReturnValue({ available: true }),
}));

vi.mock('node:child_process', () => ({
  execFileSync: (...args: unknown[]) => mockExecFileSync(...args),
}));

vi.mock('../infra/gitlab/utils.js', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>();
  return {
    ...original,
    checkGlabCli: (...args: unknown[]) => mockCheckGlabCli(...args),
  };
});

vi.mock('../shared/utils/index.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  createLogger: () => ({
    info: vi.fn(),
    debug: vi.fn(),
    error: vi.fn(),
  }),
  getErrorMessage: (e: unknown) => String(e),
}));

import { findExistingMr, listOpenMrs, createMergeRequest, commentOnMr, fetchMrReviewComments, mergeMr } from '../infra/gitlab/pr.js';

const automationLabel = 'automation';

function withGlabApiResponse(body: unknown, nextPath?: string): string {
  const headers = [
    'HTTP/2 200 OK',
    'content-type: application/json',
    ...(nextPath ? [`link: <https://gitlab.example.com/api/v4/${nextPath}>; rel="next"`] : []),
  ];
  return `${headers.join('\n')}\n\n${JSON.stringify(body)}`;
}

function getApiPath(call: unknown[]): string {
  const args = call[1] as string[];
  return args[2] as string;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockExecFileSync.mockReset();
  mockCheckGlabCli.mockReset();
  mockCheckGlabCli.mockReturnValue({ available: true });
});

describe('findExistingMr', () => {
  it('If you have an open MR, return it', () => {
    // Given
    mockExecFileSync.mockReturnValue(
      JSON.stringify([{ iid: 42, web_url: 'https://gitlab.com/org/repo/-/merge_requests/42' }]),
    );

    // When
    const result = findExistingMr('task/fix-bug', '/project');

    // Then
    expect(result).toEqual({ number: 42, url: 'https://gitlab.com/org/repo/-/merge_requests/42' });
  });

  it('Call gab mr list with --source-branch options', () => {
    // Given
    mockExecFileSync.mockReturnValue(JSON.stringify([]));

    // When
    findExistingMr('feat/my-feature', '/project');

    // Then
    const call = mockExecFileSync.mock.calls[0];
    expect(call[0]).toBe('glab');
    expect(call[1]).toContain('mr');
    expect(call[1]).toContain('list');
    expect(call[1]).toContain('--source-branch');
    expect(call[1]).toContain('feat/my-feature');
  });

  it('If no MR is available, return’undefined ’', () => {
    // Given
    mockExecFileSync.mockReturnValue(JSON.stringify([]));

    // When
    const result = findExistingMr('task/no-mr', '/project');

    // Then
    expect(result).toBeUndefined();
  });

  it('If gab CLI fails, return undefined', () => {
    // Given
    mockExecFileSync.mockImplementation(() => { throw new Error('glab: command not found'); });

    // When
    const result = findExistingMr('task/fix-bug', '/project');

    // Then
    expect(result).toBeUndefined();
  });

  it('checkGlabCli  cwd Passing', () => {
    // Given
    mockCheckGlabCli.mockReturnValue({ available: true });
    mockExecFileSync.mockReturnValue(JSON.stringify([]));

    // When
    findExistingMr('feat/branch', '/my/project');

    // Then
    expect(mockCheckGlabCli).toHaveBeenCalledWith('/my/project');
  });
});

describe('listOpenMrs', () => {
  it('Get open MR list and map to workflow items', () => {
    mockExecFileSync.mockReturnValue(withGlabApiResponse([
      {
        iid: 42,
        author: { username: 'nrslib' },
        target_branch: 'improve',
        source_branch: 'task/42',
        description: '## Summary\n\nTask summary\n\n## Execution Report\n\nWorkflow `default` completed successfully.\n\n<!-- takt:managed -->',
        labels: [automationLabel],
        source_project_id: 1,
        target_project_id: 1,
        draft: false,
        updated_at: '2026-04-20T12:00:00Z',
      },
    ]));

    const result = listOpenMrs('/project');

    expect(mockExecFileSync).toHaveBeenCalledWith(
      'glab',
      ['api', '--include', 'projects/:id/merge_requests?state=opened&per_page=100&page=1'],
      expect.objectContaining({ cwd: '/project', encoding: 'utf-8' }),
    );
    expect(result).toEqual([
      {
        number: 42,
        author: 'nrslib',
        base_branch: 'improve',
        head_branch: 'task/42',
        managed_by_takt: true,
        labels: [automationLabel],
        same_repository: true,
        draft: false,
        updated_at: '2026-04-20T12:00:00Z',
      },
    ]);
  });

  it('If not used, call the call to continue', () => {
    mockCheckGlabCli.mockReturnValueOnce({ available: false, error: 'glab unavailable' });
    mockExecFileSync.mockImplementationOnce(() => {
      throw new Error('glab unavailable');
    });

    expect(() => listOpenMrs('/project')).toThrow('glab unavailable');
    expect(mockExecFileSync).toHaveBeenCalled();
  });

  it('Get over 100 open MRs to follow pages', () => {
    const firstPage = Array.from({ length: 100 }, (_, index) => ({
      iid: index + 1,
      author: { username: `user-${index + 1}` },
      target_branch: 'improve',
      source_branch: `task/${index + 1}`,
      description: 'Human-managed body',
      labels: [],
      source_project_id: 1,
      target_project_id: 1,
      draft: false,
      updated_at: `2026-04-20T12:${String(index % 60).padStart(2, '0')}:00Z`,
    }));

    mockExecFileSync
      .mockReturnValueOnce(withGlabApiResponse(
        firstPage,
        'projects/1/merge_requests?state=opened&per_page=100&page=2',
      ))
      .mockReturnValueOnce(withGlabApiResponse([
        {
          iid: 101,
          author: { username: 'nrslib' },
          target_branch: 'improve',
          source_branch: 'task/101',
          description: '## Summary\n\nTask summary\n\n## Execution Report\n\nTask completed successfully.\n\n<!-- takt:managed -->',
          labels: [automationLabel],
          source_project_id: 1,
          target_project_id: 1,
          draft: false,
          updated_at: '2026-04-21T00:00:00Z',
        },
      ]));

    const result = listOpenMrs('/project');

    expect(mockExecFileSync).toHaveBeenNthCalledWith(
      1,
      'glab',
      ['api', '--include', 'projects/:id/merge_requests?state=opened&per_page=100&page=1'],
      expect.objectContaining({ cwd: '/project', encoding: 'utf-8' }),
    );
    expect(mockExecFileSync).toHaveBeenNthCalledWith(
      2,
      'glab',
      ['api', '--include', 'projects/1/merge_requests?state=opened&per_page=100&page=2'],
      expect.objectContaining({ cwd: '/project', encoding: 'utf-8' }),
    );
    expect(result).toHaveLength(101);
    expect(result[100]).toEqual({
      number: 101,
      author: 'nrslib',
      base_branch: 'improve',
      head_branch: 'task/101',
      managed_by_takt: true,
      labels: [automationLabel],
      same_repository: true,
      draft: false,
      updated_at: '2026-04-21T00:00:00Z',
    });
  });

  it('Fork MR maps to same_replicity: false', () => {
    mockExecFileSync.mockReturnValue(withGlabApiResponse([
      {
        iid: 52,
        author: { username: 'fork-user' },
        target_branch: 'improve',
        source_branch: 'takt/52/forked-branch',
        description: 'Human-managed body',
        labels: [automationLabel],
        source_project_id: 2,
        target_project_id: 1,
        draft: false,
        updated_at: '2026-04-21T01:00:00Z',
      },
    ]));

    const result = listOpenMrs('/project');

    expect(result).toEqual([
      {
        number: 52,
        author: 'fork-user',
        base_branch: 'improve',
        head_branch: 'takt/52/forked-branch',
        managed_by_takt: false,
        labels: [automationLabel],
        same_repository: false,
        draft: false,
        updated_at: '2026-04-21T01:00:00Z',
      },
    ]);
  });

  it('Clear error if verbinization link goes beyond the limit', () => {
    let page = 1;
    mockExecFileSync.mockImplementation(() => {
      const response = withGlabApiResponse(
        [{
          iid: page,
          author: { username: 'nrslib' },
          target_branch: 'improve',
          source_branch: `task/${page}`,
          description: 'Human-managed body',
          labels: [],
          source_project_id: 1,
          target_project_id: 1,
          draft: false,
          updated_at: '2026-04-21T00:00:00Z',
        }],
        `projects/1/merge_requests?state=opened&per_page=100&page=${page + 1}`,
      );
      page += 1;
      return response;
    });

    expect(() => listOpenMrs('/project')).toThrow(
      'Pagination limit exceeded while fetching open merge request list (>100 pages)',
    );
  });

  it('The camera-repot MR maps to true even without a label', () => {
    mockExecFileSync.mockReturnValue(withGlabApiResponse([
      {
        iid: 78,
        author: { username: 'nrslib' },
        target_branch: 'improve',
        source_branch: 'takt/78/managed-without-label',
        description: '## Summary\n\nTask summary\n\n## Execution Report\n\nTask completed successfully.\n\n<!-- takt:managed -->',
        labels: [],
        source_project_id: 1,
        target_project_id: 1,
        draft: false,
        updated_at: '2026-04-21T02:30:00Z',
      },
    ]));

    expect(listOpenMrs('/project')).toEqual([
      expect.objectContaining({
        number: 78,
        managed_by_takt: true,
        labels: [],
        same_repository: true,
      }),
    ]);
  });

  it('Using simple TAKT MR text alone, map to handle_by_takt: absolute', () => {
    mockExecFileSync.mockReturnValue(withGlabApiResponse([
      {
        iid: 77,
        author: { username: 'nrslib' },
        target_branch: 'improve',
        source_branch: 'takt/77/legacy-task',
        description: '## Summary\n\nTask summary\n\n## Execution Report\n\nWorkflow `default` completed successfully.',
        labels: [],
        source_project_id: 1,
        target_project_id: 1,
        draft: false,
        updated_at: '2026-04-21T02:00:00Z',
      },
    ]));

    expect(listOpenMrs('/project')).toEqual([
      expect.objectContaining({
        number: 77,
        managed_by_takt: false,
      }),
    ]);
  });
});

describe('createMergeRequest', () => {
  beforeEach(() => {
    mockExecFileSync.mockImplementation((_command: unknown, args: unknown[]) => {
      const argv = args as string[];
      if (argv[0] === 'mr' && argv[1] === 'create') {
        return 'https://gitlab.com/org/repo/-/merge_requests/1\n';
      }
      return '';
    });
  });

  it('When successful, return success: true and URL', () => {
    // When
    const result = createMergeRequest({
      branch: 'feat/my-branch',
      title: 'My MR',
      body: 'MR body',
    }, '/project');

    // Then
    expect(result.success).toBe(true);
    expect(result.url).toBe('https://gitlab.com/org/repo/-/merge_requests/1');
  });

  it('(not --source-branch options to pass banch.)', () => {
    // Given
    // When
    createMergeRequest({
      branch: 'feat/my-branch',
      title: 'My MR',
      body: 'MR body',
    }, '/project');

    // Then
    const call = mockExecFileSync.mock.calls.find((args) => (args[1] as string[])[0] === 'mr' && (args[1] as string[])[1] === 'create');
    expect(call[1]).toContain('--source-branch');
    expect(call[1]).not.toContain('--head');
  });

  it('--description, passing body in options (not --body)', () => {
    // Given
    // When
    createMergeRequest({
      branch: 'feat/my-branch',
      title: 'My MR',
      body: 'MR body',
    }, '/project');

    // Then
    const call = mockExecFileSync.mock.calls.find((args) => (args[1] as string[])[0] === 'mr' && (args[1] as string[])[1] === 'create');
    expect(call[1]).toContain('--description');
    expect(call[1]).not.toContain('--body');
  });

  it('draft: if true, args will contain --draft', () => {
    // Given
    // When
    createMergeRequest({
      branch: 'feat/my-branch',
      title: 'Draft MR',
      body: 'body',
      draft: true,
    }, '/project');

    // Then
    const call = mockExecFileSync.mock.calls.find((args) => (args[1] as string[])[0] === 'mr' && (args[1] as string[])[1] === 'create');
    expect(call[1]).toContain('--draft');
  });

  it('draft: for fose, args does not contain --draft', () => {
    // Given
    // When
    createMergeRequest({
      branch: 'feat/my-branch',
      title: 'MR',
      body: 'body',
      draft: false,
    }, '/project');

    // Then
    const call = mockExecFileSync.mock.calls.find((args) => (args[1] as string[])[0] === 'mr' && (args[1] as string[])[1] === 'create');
    expect(call[1]).not.toContain('--draft');
  });

  it('If base is specified, pass it with --target-Branch', () => {
    // Given
    // When
    createMergeRequest({
      branch: 'feat/my-branch',
      title: 'MR',
      body: 'body',
      base: 'develop',
    }, '/project');

    // Then
    const call = mockExecFileSync.mock.calls.find((args) => (args[1] as string[])[0] === 'mr' && (args[1] as string[])[1] === 'create');
    expect(call[1]).toContain('--target-branch');
    expect(call[1]).toContain('develop');
  });

  it('Only if the label is specified - send the label as it is', () => {
    createMergeRequest({
      branch: 'feat/my-branch',
      title: 'My MR',
      body: 'MR body',
      labels: ['release-blocker', 'automation'],
    }, '/project');

    const createCall = mockExecFileSync.mock.calls.find(
      (args) => (args[1] as string[])[0] === 'mr' && (args[1] as string[])[1] === 'create',
    );
    expect(createCall?.[1]).toEqual(expect.arrayContaining([
      '--label',
      'release-blocker',
      '--label',
      'automation',
    ]));
  });

  it('Do not add label-related side effects when not specified', () => {
    createMergeRequest({
      branch: 'feat/my-branch',
      title: 'My MR',
      body: 'MR body',
    }, '/project');

    const createCall = mockExecFileSync.mock.calls.find(
      (args) => (args[1] as string[])[0] === 'mr' && (args[1] as string[])[1] === 'create',
    );
    expect(createCall?.[1]).not.toContain('--label');
    expect(mockExecFileSync).toHaveBeenCalledTimes(1);
  });

  it('If gab mr creation failed, return success: fose', () => {
    // Given
    mockExecFileSync.mockImplementation(() => { throw new Error('API error'); });

    // When
    const result = createMergeRequest({
      branch: 'feat/fail',
      title: 'Fail MR',
      body: 'body',
    }, '/project');

    // Then
    expect(result.success).toBe(false);
    expect(result.error).toBeDefined();
  });

  it('checkGlabCli  cwd Passing', () => {
    // Given
    mockCheckGlabCli.mockReturnValue({ available: true });
    mockExecFileSync.mockReturnValue('https://gitlab.com/org/repo/-/merge_requests/99\n');

    // When
    createMergeRequest({
      branch: 'feat/branch',
      title: 'MR',
      body: 'body',
    }, '/my/project');

    // Then
    expect(mockCheckGlabCli).toHaveBeenCalledWith('/my/project');
  });

  it('If repo is specified, drop an obvious error', () => {
    // Given
    const options = {
      branch: 'feat/my-branch',
      title: 'MR with repo',
      body: 'body',
      repo: 'org/repo',
    };

    // When
    const execute = () => createMergeRequest(options, '/project');

    // Then
    expect(execute).toThrow('--repo is not supported with GitLab provider. Use cwd context instead.');
    expect(mockExecFileSync).not.toHaveBeenCalled();
    expect(mockCheckGlabCli).not.toHaveBeenCalled();
  });
});

describe('commentOnMr', () => {
  it('When successful, return success: True', () => {
    // Given
    mockExecFileSync.mockReturnValue('');

    // When
    const result = commentOnMr(42, 'LGTM', '/project');

    // Then
    expect(result).toEqual({ success: true });
  });

  it('Use the gab mrnoe command', () => {
    // Given
    mockExecFileSync.mockReturnValue('');

    // When
    commentOnMr(42, 'Comment body', '/project');

    // Then
    const call = mockExecFileSync.mock.calls[0];
    expect(call[0]).toBe('glab');
    expect(call[1]).toContain('mr');
    expect(call[1]).toContain('note');
    expect(call[1]).toContain('42');
  });

  it('If failed, return success: false and error message', () => {
    // Given
    mockExecFileSync.mockImplementation(() => { throw new Error('Permission denied'); });

    // When
    const result = commentOnMr(42, 'comment', '/project');

    // Then
    expect(result.success).toBe(false);
    expect(result.error).toBeDefined();
  });

  it('checkGlabCli  cwd Passing', () => {
    // Given
    mockCheckGlabCli.mockReturnValue({ available: true });
    mockExecFileSync.mockReturnValue('');

    // When
    commentOnMr(42, 'LGTM', '/my/project');

    // Then
    expect(mockCheckGlabCli).toHaveBeenCalledWith('/my/project');
  });
});

describe('mergeMr', () => {
  it('When successful, return success: True', () => {
    mockExecFileSync.mockReturnValue('');

    const result = mergeMr(42, '/project');

    expect(result).toEqual({ success: true });
  });

  it('Call gab mr mege with --remove-source-branch-yes', () => {
    mockExecFileSync.mockReturnValue('');

    mergeMr(42, '/project');

    const call = mockExecFileSync.mock.calls[0];
    expect(call[0]).toBe('glab');
    expect(call[1]).toEqual(['mr', 'merge', '42', '--remove-source-branch', '--yes']);
    expect(call[2]).toEqual(expect.objectContaining({ cwd: '/project', encoding: 'utf-8' }));
  });

  it('If failed, return success: false and error message', () => {
    mockExecFileSync.mockImplementation(() => { throw new Error('merge denied'); });

    const result = mergeMr(42, '/project');

    expect(result.success).toBe(false);
    expect(result.error).toContain('merge denied');
  });

  it('glab CLI If not available execFileSync not calling failures', () => {
    mockCheckGlabCli.mockReturnValueOnce({ available: false, error: 'glab unavailable' });

    const result = mergeMr(42, '/project');

    expect(result).toEqual({ success: false, error: 'glab unavailable' });
    expect(mockExecFileSync).not.toHaveBeenCalled();
  });

  it('checkGlabCli  cwd Passing', () => {
    mockCheckGlabCli.mockReturnValue({ available: true });
    mockExecFileSync.mockReturnValue('');

    mergeMr(42, '/my/project');

    expect(mockCheckGlabCli).toHaveBeenCalledWith('/my/project');
  });
});

describe('closeMr', () => {
  it('Call gab mr close without banch delete', () => {
    const closeMr = (gitlabPrModule as Record<string, unknown>).closeMr as
      | ((mrNumber: number, cwd: string) => { success: boolean; error?: string })
      | undefined;

    expect(closeMr).toBeTypeOf('function');
    mockExecFileSync.mockReturnValue('');

    const result = closeMr!(42, '/project');

    expect(result).toEqual({ success: true });
    expect(mockExecFileSync).toHaveBeenCalledWith(
      'glab',
      ['mr', 'close', '42'],
      expect.objectContaining({ cwd: '/project', encoding: 'utf-8' }),
    );
    const args = mockExecFileSync.mock.calls[0]?.[1] as string[];
    expect(args).not.toContain('--remove-source-branch');
    expect(args).not.toContain('--comment');
    expect(args).not.toContain('--body');
  });

  it('glab CLI If not available execFileSync not calling failures', () => {
    const closeMr = (gitlabPrModule as Record<string, unknown>).closeMr as
      | ((mrNumber: number, cwd: string) => { success: boolean; error?: string })
      | undefined;

    expect(closeMr).toBeTypeOf('function');
    mockCheckGlabCli.mockReturnValueOnce({ available: false, error: 'glab unavailable' });

    const result = closeMr!(42, '/project');

    expect(result).toEqual({ success: false, error: 'glab unavailable' });
    expect(mockExecFileSync).not.toHaveBeenCalled();
  });

  it('If gab mr close failed, return success: fose', () => {
    const closeMr = (gitlabPrModule as Record<string, unknown>).closeMr as
      | ((mrNumber: number, cwd: string) => { success: boolean; error?: string })
      | undefined;

    expect(closeMr).toBeTypeOf('function');
    mockExecFileSync.mockImplementation(() => { throw new Error('close denied'); });

    const result = closeMr!(42, '/project');

    expect(result.success).toBe(false);
    expect(result.error).toContain('close denied');
  });
});

describe('fetchMrReviewComments', () => {
  /** Helper: minimal MR view response */
  function makeMrViewResponse(overrides: Partial<{
    iid: number;
    title: string;
    description: string | null;
    web_url: string;
    source_branch: string;
    target_branch: string;
  }> = {}) {
    return {
      iid: overrides.iid ?? 1,
      title: overrides.title ?? 'MR',
      description: overrides.description ?? '',
      web_url: overrides.web_url ?? 'https://gitlab.com/org/repo/-/merge_requests/1',
      source_branch: overrides.source_branch ?? 'feat/x',
      target_branch: overrides.target_branch ?? 'main',
    };
  }

  it('Combining MR metadata and notebooks return PrReviewData', () => {
    // Given: glab mr view returns MR metadata
    const mrViewResponse = makeMrViewResponse({
      iid: 456,
      title: 'Fix auth bug',
      description: 'MR description',
      web_url: 'https://gitlab.com/org/repo/-/merge_requests/456',
      source_branch: 'fix/auth-bug',
      target_branch: 'main',
    });
    // glab api returns diffs
    const diffsResponse = [
      { new_path: 'src/auth.ts' },
      { new_path: 'src/auth.test.ts' },
    ];
    // glab api returns notes (discussions)
    const notesResponse = [
      {
        body: 'General comment on MR',
        author: { username: 'commenter1' },
        system: false,
        type: null,
      },
    ];
    // glab api returns discussions with inline diff notes
    const discussionsResponse = [
      {
        notes: [
          {
            body: 'Fix null check here',
            author: { username: 'reviewer1' },
            system: false,
            position: {
              new_path: 'src/auth.ts',
              new_line: 42,
            },
          },
        ],
      },
    ];
    mockExecFileSync
      .mockReturnValueOnce(JSON.stringify(mrViewResponse))
      .mockReturnValueOnce(JSON.stringify(diffsResponse))
      .mockReturnValueOnce(JSON.stringify(notesResponse))
      .mockReturnValueOnce(JSON.stringify(discussionsResponse));

    // When
    const result = fetchMrReviewComments(456, '/project');

    // Then
    expect(result.number).toBe(456);
    expect(result.title).toBe('Fix auth bug');
    expect(result.body).toBe('MR description');
    expect(result.url).toBe('https://gitlab.com/org/repo/-/merge_requests/456');
    expect(result.headRefName).toBe('fix/auth-bug');
    expect(result.baseRefName).toBe('main');
    expect(result.files).toEqual(['src/auth.ts', 'src/auth.test.ts']);
    expect(result.comments).toEqual([
      { author: 'commenter1', body: 'General comment on MR' },
    ]);
    expect(result.reviews).toEqual([
      { author: 'reviewer1', body: 'Fix null check here', path: 'src/auth.ts', line: 42 },
    ]);
  });

  it('System, skip notes', () => {
    // Given
    const mrViewResponse = makeMrViewResponse({ iid: 10 });
    const notesResponse = [
      { body: 'approved this merge request', author: { username: 'bot' }, system: true, type: null },
      { body: 'Actual comment', author: { username: 'reviewer' }, system: false, type: null },
    ];
    mockExecFileSync
      .mockReturnValueOnce(JSON.stringify(mrViewResponse))
      .mockReturnValueOnce(JSON.stringify([])) // diffs API
      .mockReturnValueOnce(JSON.stringify(notesResponse))
      .mockReturnValueOnce(JSON.stringify([])); // no discussions

    // When
    const result = fetchMrReviewComments(10, '/project');

    // Then
    expect(result.comments).toEqual([
      { author: 'reviewer', body: 'Actual comment' },
    ]);
  });

  it('Map to empty character if design is null', () => {
    // Given
    const mrViewResponse = makeMrViewResponse({ iid: 11, description: null });
    mockExecFileSync
      .mockReturnValueOnce(JSON.stringify(mrViewResponse))
      .mockReturnValueOnce(JSON.stringify([])) // diffs API
      .mockReturnValueOnce(JSON.stringify([]))
      .mockReturnValueOnce(JSON.stringify([]));

    // When
    const result = fetchMrReviewComments(11, '/project');

    // Then
    expect(result.body).toBe('');
  });

  it('Skip inline comments in the discussion if no position is available', () => {
    // Given
    const mrViewResponse = makeMrViewResponse({ iid: 12 });
    const discussionsResponse = [
      {
        notes: [
          {
            body: 'General discussion note',
            author: { username: 'reviewer1' },
            system: false,
            // no position field
          },
        ],
      },
      {
        notes: [
          {
            body: 'Inline note',
            author: { username: 'reviewer2' },
            system: false,
            position: { new_path: 'src/foo.ts', new_line: 10 },
          },
        ],
      },
    ];
    mockExecFileSync
      .mockReturnValueOnce(JSON.stringify(mrViewResponse))
      .mockReturnValueOnce(JSON.stringify([])) // diffs API
      .mockReturnValueOnce(JSON.stringify([]))
      .mockReturnValueOnce(JSON.stringify(discussionsResponse));

    // When
    const result = fetchMrReviewComments(12, '/project');

    // Then
    expect(result.reviews).toEqual([
      { author: 'reviewer2', body: 'Inline note', path: 'src/foo.ts', line: 10 },
    ]);
  });

  it('Throw exceptions in case of error', () => {
    // Given
    mockExecFileSync.mockImplementation(() => { throw new Error('glab: MR not found'); });

    // When / Then
    expect(() => fetchMrReviewComments(999, '/project')).toThrow();
  });

  it('Drops a specific error message if gab mrview returns an invalid JSON', () => {
    // Given
    mockExecFileSync.mockReturnValue('<html>502 Bad Gateway</html>');

    // When / Then
    expect(() => fetchMrReviewComments(100, '/project')).toThrow('glab returned invalid JSON');
  });

  it('Drops a specific error message if notes APl returns an invalid JSON', () => {
    // Given
    const mrViewResponse = makeMrViewResponse({ iid: 101 });
    mockExecFileSync
      .mockReturnValueOnce(JSON.stringify(mrViewResponse))
      .mockReturnValueOnce(JSON.stringify([])) // diffs API
      .mockReturnValueOnce('invalid json');

    // When / Then
    expect(() => fetchMrReviewComments(101, '/project')).toThrow('glab returned invalid JSON');
  });

  it('Drops clear error messages if decodings APl returns invalid JSON', () => {
    // Given
    const mrViewResponse = makeMrViewResponse({ iid: 102 });
    mockExecFileSync
      .mockReturnValueOnce(JSON.stringify(mrViewResponse))
      .mockReturnValueOnce(JSON.stringify([])) // diffs API
      .mockReturnValueOnce(JSON.stringify([]))
      .mockReturnValueOnce('not json');

    // When / Then
    expect(() => fetchMrReviewComments(102, '/project')).toThrow('glab returned invalid JSON');
  });

  it('diffs, noes, decodings APl contains per_page parameters', () => {
    // Given
    const mrViewResponse = makeMrViewResponse({ iid: 200 });
    mockExecFileSync
      .mockReturnValueOnce(JSON.stringify(mrViewResponse))
      .mockReturnValueOnce(JSON.stringify([])) // diffs API
      .mockReturnValueOnce(JSON.stringify([]))
      .mockReturnValueOnce(JSON.stringify([]));

    // When
    fetchMrReviewComments(200, '/project');

    // Then: verify diffs API call has per_page (call index 1, after mr view)
    const diffsCall = mockExecFileSync.mock.calls[1];
    const diffsApiPath = getApiPath(diffsCall);
    expect(diffsApiPath).toContain('per_page=100');
    expect(diffsApiPath).toContain('diffs');

    // Then: verify notes API call has per_page (call index 2)
    const notesCall = mockExecFileSync.mock.calls[2];
    const notesApiPath = getApiPath(notesCall);
    expect(notesApiPath).toContain('per_page=100');

    // Then: verify discussions API call has per_page (call index 3)
    const discussionsCall = mockExecFileSync.mock.calls[3];
    const discussionsApiPath = getApiPath(discussionsCall);
    expect(discussionsApiPath).toContain('per_page=100');
  });

  it('(If noes is 100, fetch the next page)', () => {
    // Given
    const mrViewResponse = makeMrViewResponse({ iid: 300 });
    const firstPageNotes = Array.from({ length: 100 }, (_, i) => ({
      body: `Note ${i + 1}`,
      author: { username: 'commenter' },
      system: false,
    }));
    const secondPageNotes = [
      { body: 'Note 101', author: { username: 'commenter' }, system: false },
    ];
    mockExecFileSync
      .mockReturnValueOnce(JSON.stringify(mrViewResponse))
      .mockReturnValueOnce(JSON.stringify([])) // diffs API
      .mockReturnValueOnce(withGlabApiResponse(
        firstPageNotes,
        'projects/1/merge_requests/300/notes?per_page=100&page=2',
      ))
      .mockReturnValueOnce(withGlabApiResponse(secondPageNotes))
      .mockReturnValueOnce(JSON.stringify([])); // discussions (single page)

    // When
    const result = fetchMrReviewComments(300, '/project');

    // Then
    expect(result.comments).toHaveLength(101);
    expect(result.comments[100]).toEqual({ author: 'commenter', body: 'Note 101' });
  });

  it('The page parameter will grow correctly with the ”nots” pagenation', () => {
    // Given
    const mrViewResponse = makeMrViewResponse({ iid: 301 });
    const firstPage = Array.from({ length: 100 }, (_, i) => ({
      body: `Note ${i}`,
      author: { username: 'user' },
      system: false,
    }));
    const secondPage = [
      { body: 'Last note', author: { username: 'user' }, system: false },
    ];
    mockExecFileSync
      .mockReturnValueOnce(JSON.stringify(mrViewResponse))
      .mockReturnValueOnce(JSON.stringify([])) // diffs API
      .mockReturnValueOnce(withGlabApiResponse(
        firstPage,
        'projects/1/merge_requests/301/notes?per_page=100&page=2',
      ))
      .mockReturnValueOnce(withGlabApiResponse(secondPage))
      .mockReturnValueOnce(JSON.stringify([])); // discussions

    // When
    fetchMrReviewComments(301, '/project');

    // Then: verify page=1 for notes (call index 2, after mr view + diffs API)
    const notesCall1 = mockExecFileSync.mock.calls[2];
    const apiPath1 = getApiPath(notesCall1);
    expect(apiPath1).toContain('page=1');
    expect(apiPath1).toContain('notes');

    // Then: verify page=2 for notes
    const notesCall2 = mockExecFileSync.mock.calls[3];
    const apiPath2 = getApiPath(notesCall2);
    expect(apiPath2).toContain('page=2');
    expect(apiPath2).toContain('notes');
  });

  it('(If decossions is 100, fetch the next page)', () => {
    // Given
    const mrViewResponse = makeMrViewResponse({ iid: 302 });
    const firstPageDiscussions = Array.from({ length: 100 }, (_, i) => ({
      notes: [{
        body: `Discussion ${i + 1}`,
        author: { username: 'reviewer' },
        system: false,
        position: { new_path: 'src/app.ts', new_line: i + 1 },
      }],
    }));
    const secondPageDiscussions = [{
      notes: [{
        body: 'Discussion 101',
        author: { username: 'reviewer' },
        system: false,
        position: { new_path: 'src/app.ts', new_line: 101 },
      }],
    }];
    mockExecFileSync
      .mockReturnValueOnce(JSON.stringify(mrViewResponse))
      .mockReturnValueOnce(JSON.stringify([])) // diffs API
      .mockReturnValueOnce(JSON.stringify([])) // notes (empty, single page)
      .mockReturnValueOnce(withGlabApiResponse(
        firstPageDiscussions,
        'projects/1/merge_requests/302/discussions?per_page=100&page=2',
      ))
      .mockReturnValueOnce(withGlabApiResponse(secondPageDiscussions));

    // When
    const result = fetchMrReviewComments(302, '/project');

    // Then
    expect(result.reviews).toHaveLength(101);
    expect(result.reviews[100]).toEqual({
      author: 'reviewer',
      body: 'Discussion 101',
      path: 'src/app.ts',
      line: 101,
    });
  });

  it('The page parameter will be properly increased with decossions pagenation', () => {
    // Given
    const mrViewResponse = makeMrViewResponse({ iid: 303 });
    const firstPage = Array.from({ length: 100 }, (_, i) => ({
      notes: [{
        body: `D${i}`,
        author: { username: 'r' },
        system: false,
        position: { new_path: 'a.ts', new_line: i },
      }],
    }));
    const secondPage = [{
      notes: [{
        body: 'Last',
        author: { username: 'r' },
        system: false,
        position: { new_path: 'a.ts', new_line: 100 },
      }],
    }];
    mockExecFileSync
      .mockReturnValueOnce(JSON.stringify(mrViewResponse))
      .mockReturnValueOnce(JSON.stringify([])) // diffs API
      .mockReturnValueOnce(JSON.stringify([])) // notes
      .mockReturnValueOnce(withGlabApiResponse(
        firstPage,
        'projects/1/merge_requests/303/discussions?per_page=100&page=2',
      ))
      .mockReturnValueOnce(withGlabApiResponse(secondPage));

    // When
    fetchMrReviewComments(303, '/project');

    // Then: discussions page=1 (call index 3, after mr view + diffs API + notes)
    const discCall1 = mockExecFileSync.mock.calls[3];
    const discPath1 = getApiPath(discCall1);
    expect(discPath1).toContain('page=1');
    expect(discPath1).toContain('discussions');

    // Then: discussions page=2
    const discCall2 = mockExecFileSync.mock.calls[4];
    const discPath2 = getApiPath(discCall2);
    expect(discPath2).toContain('page=2');
    expect(discPath2).toContain('discussions');
  });

  it('Excluded from general comment if noes contains a DiffNote with position', () => {
    // Given
    const mrViewResponse = makeMrViewResponse({ iid: 400 });
    const notesResponse = [
      {
        body: 'General comment',
        author: { username: 'commenter1' },
        system: false,
      },
      {
        body: 'Inline diff note that should be excluded',
        author: { username: 'reviewer1' },
        system: false,
        position: { new_path: 'src/foo.ts', new_line: 10 },
      },
      {
        body: 'Another general comment',
        author: { username: 'commenter2' },
        system: false,
      },
    ];
    const discussionsResponse = [
      {
        notes: [{
          body: 'Inline diff note that should be excluded',
          author: { username: 'reviewer1' },
          system: false,
          position: { new_path: 'src/foo.ts', new_line: 10 },
        }],
      },
    ];
    mockExecFileSync
      .mockReturnValueOnce(JSON.stringify(mrViewResponse))
      .mockReturnValueOnce(JSON.stringify([])) // diffs API
      .mockReturnValueOnce(JSON.stringify(notesResponse))
      .mockReturnValueOnce(JSON.stringify(discussionsResponse));

    // When
    const result = fetchMrReviewComments(400, '/project');

    // Then: DiffNote excluded from comments, only general comments remain
    expect(result.comments).toEqual([
      { author: 'commenter1', body: 'General comment' },
      { author: 'commenter2', body: 'Another general comment' },
    ]);
    // DiffNote appears in reviews via discussions
    expect(result.reviews).toEqual([
      { author: 'reviewer1', body: 'Inline diff note that should be excluded', path: 'src/foo.ts', line: 10 },
    ]);
  });

  it('Get changes file list via GitLab APl', () => {
    // Given
    const mrViewResponse = makeMrViewResponse({ iid: 500 });
    const diffsResponse = [
      { new_path: 'src/a.ts' },
      { new_path: 'src/b.ts' },
    ];
    mockExecFileSync
      .mockReturnValueOnce(JSON.stringify(mrViewResponse))
      .mockReturnValueOnce(JSON.stringify(diffsResponse))
      .mockReturnValueOnce(JSON.stringify([]))
      .mockReturnValueOnce(JSON.stringify([]));

    // When
    const result = fetchMrReviewComments(500, '/project');

    // Then
    expect(result.files).toEqual(['src/a.ts', 'src/b.ts']);
    const diffsCall = mockExecFileSync.mock.calls[1];
    expect(diffsCall[0]).toBe('glab');
    expect(diffsCall[1][0]).toBe('api');
    const diffsApiPath = getApiPath(diffsCall);
    expect(diffsApiPath).toContain('merge_requests/500/diffs');
  });

  it('Returns an empty array if diffs APl returns an empty array', () => {
    // Given
    const mrViewResponse = makeMrViewResponse({ iid: 501 });
    mockExecFileSync
      .mockReturnValueOnce(JSON.stringify(mrViewResponse))
      .mockReturnValueOnce(JSON.stringify([])) // empty diffs
      .mockReturnValueOnce(JSON.stringify([]))
      .mockReturnValueOnce(JSON.stringify([]));

    // When
    const result = fetchMrReviewComments(501, '/project');

    // Then
    expect(result.files).toEqual([]);
  });

  it('Do not get additional pages if not less than 100', () => {
    // Given
    const mrViewResponse = makeMrViewResponse({ iid: 304 });
    const fewNotes = Array.from({ length: 50 }, (_, i) => ({
      body: `Note ${i}`,
      author: { username: 'user' },
      system: false,
    }));
    mockExecFileSync
      .mockReturnValueOnce(JSON.stringify(mrViewResponse))
      .mockReturnValueOnce(JSON.stringify([])) // diffs API
      .mockReturnValueOnce(JSON.stringify(fewNotes))
      .mockReturnValueOnce(JSON.stringify([])); // discussions

    // When
    fetchMrReviewComments(304, '/project');

    // Then: 4 calls total (mr view + diffs API + 1 page notes + 1 page discussions)
    expect(mockExecFileSync).toHaveBeenCalledTimes(4);
  });

  it('cwd  glab mr view  execFileSync Pass to', () => {
    // Given
    const mrViewResponse = makeMrViewResponse({ iid: 600 });
    mockExecFileSync
      .mockReturnValueOnce(JSON.stringify(mrViewResponse))
      .mockReturnValueOnce(JSON.stringify([])) // diffs API
      .mockReturnValueOnce(JSON.stringify([]))
      .mockReturnValueOnce(JSON.stringify([]));

    // When
    fetchMrReviewComments(600, '/worktree/clone');

    // Then: cwd passed to gab mr view
    const mrViewCall = mockExecFileSync.mock.calls[0];
    expect(mrViewCall[2]).toHaveProperty('cwd', '/worktree/clone');
  });

  it('Bring cwd to fetchAllPagesdiffs, noes, disses)', () => {
    // Given
    const mrViewResponse = makeMrViewResponse({ iid: 601 });
    mockExecFileSync
      .mockReturnValueOnce(JSON.stringify(mrViewResponse))
      .mockReturnValueOnce(JSON.stringify([])) // diffs API
      .mockReturnValueOnce(JSON.stringify([]))
      .mockReturnValueOnce(JSON.stringify([]));

    // When
    fetchMrReviewComments(601, '/worktree/clone');

    // Then: cwd is passed to all execFileSync calls
    for (const call of mockExecFileSync.mock.calls) {
      expect(call[2]).toHaveProperty('cwd', '/worktree/clone');
    }
  });

});
