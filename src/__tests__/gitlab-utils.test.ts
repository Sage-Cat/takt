/**
 * Tests for gitlab/utils module
 *
 * Tests parseJson, checkGlabCli, and fetchAllPages.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockExecFileSync = vi.fn();
vi.mock('node:child_process', () => ({
  execFileSync: (...args: unknown[]) => mockExecFileSync(...args),
}));

const { mockGetRemoteHostname } = vi.hoisted(() => ({
  mockGetRemoteHostname: vi.fn(),
}));
vi.mock('../infra/git/detect.js', () => ({
  getRemoteHostname: (...args: unknown[]) => mockGetRemoteHostname(...args),
}));

import { parseJson, checkGlabCli, fetchAllPages } from '../infra/gitlab/utils.js';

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
});

describe('parseJson', () => {
  it('Pass a valid JSON', () => {
    const result = parseJson<{ key: string }>('{"key":"value"}', 'test');
    expect(result).toEqual({ key: 'value' });
  });

  it('Drop error with context for invalid JSON', () => {
    expect(() => parseJson('not json', 'test context')).toThrow(
      'glab returned invalid JSON (test context)',
    );
  });
});

describe('checkGlabCli', () => {
  describe('If hostname can be retrieved (sertified)', () => {
    it('If the object host is certified, return available: True', () => {
      // Given: request URL to gitab. example.com
      mockGetRemoteHostname.mockReturnValue('gitlab.example.com');
      // gab ath state --hostname gitb. example. com succeeded
      mockExecFileSync.mockReturnValue('');

      // When
      const result = checkGlabCli('/project');

      // Then
      expect(result).toEqual({ available: true });
    });

    it('Call gab ath state --hostname option', () => {
      // Given
      mockGetRemoteHostname.mockReturnValue('gitlab.example.com');
      mockExecFileSync.mockReturnValue('');

      // When
      checkGlabCli('/project');

      // Then
      const call = mockExecFileSync.mock.calls[0]!;
      expect(call[0]).toBe('glab');
      expect(call[1]).toContain('auth');
      expect(call[1]).toContain('status');
      expect(call[1]).toContain('--hostname');
      expect(call[1]).toContain('gitlab.example.com');
    });

    it('If the object host is unsurpassed, return available: full and authentication error', () => {
      // Given
      mockGetRemoteHostname.mockReturnValue('gitlab.example.com');
      // gab ath state --hostname gitb. example. com failed
      mockExecFileSync
        .mockImplementationOnce(() => { throw new Error('not logged in'); })
        // gab --version is successful and installed)
        .mockReturnValueOnce('glab version 1.36.0');

      // When
      const result = checkGlabCli('/project');

      // Then
      expect(result).toMatchObject({ available: false, error: expect.stringContaining('not authenticated') });
    });

    it('If not installed, return available: fose and installation error', () => {
      // Given
      mockGetRemoteHostname.mockReturnValue('gitlab.example.com');
      // both gab aus state and gab-version failed
      mockExecFileSync
        .mockImplementationOnce(() => { throw new Error('command not found'); })
        .mockImplementationOnce(() => { throw new Error('command not found'); });

      // When
      const result = checkGlabCli('/project');

      // Then
      expect(result).toMatchObject({ available: false, error: expect.stringContaining('not installed') });
    });

    it('cwd  getRemoteHostname Pass to', () => {
      // Given
      mockGetRemoteHostname.mockReturnValue('gitlab.example.com');
      mockExecFileSync.mockReturnValue('');

      // When
      checkGlabCli('/my/project/path');

      // Then
      expect(mockGetRemoteHostname).toHaveBeenCalledWith('/my/project/path');
    });

    it('execFileSync  cwd Passing', () => {
      // Given
      mockGetRemoteHostname.mockReturnValue('gitlab.example.com');
      mockExecFileSync.mockReturnValue('');

      // When
      checkGlabCli('/worktree/clone');

      // Then: glab auth status  execFileSync  cwd Contact Us
      const call = mockExecFileSync.mock.calls[0]!;
      expect(call[2]).toHaveProperty('cwd', '/worktree/clone');
    });
  });

  describe('(If hostname cannot be retrieved, fallback)', () => {
    it('Fall back to (all gab ath status) and return available: True', () => {
      // Given: Fetching host name failed
      mockGetRemoteHostname.mockReturnValue(undefined);
      // successful (noath status arguments)
      mockExecFileSync.mockReturnValue('');

      // When
      const result = checkGlabCli('/project');

      // Then
      expect(result).toEqual({ available: true });
    });

    it('Do not grant --hostname option on fallback', () => {
      // Given
      mockGetRemoteHostname.mockReturnValue(undefined);
      mockExecFileSync.mockReturnValue('');

      // When
      checkGlabCli('/project');

      // Then
      const call = mockExecFileSync.mock.calls[0]!;
      expect(call[0]).toBe('glab');
      expect(call[1]).toContain('auth');
      expect(call[1]).toContain('status');
      expect(call[1]).not.toContain('--hostname');
    });

    it('If authentication fails on fallback, return authentication error', () => {
      // Given
      mockGetRemoteHostname.mockReturnValue(undefined);
      mockExecFileSync
        .mockImplementationOnce(() => { throw new Error('not logged in'); })
        .mockReturnValueOnce('glab version 1.36.0');

      // When
      const result = checkGlabCli('/project');

      // Then
      expect(result).toMatchObject({ available: false, error: expect.stringContaining('not authenticated') });
    });

    it('If not installed, return installation error on fallback', () => {
      // Given
      mockGetRemoteHostname.mockReturnValue(undefined);
      mockExecFileSync
        .mockImplementationOnce(() => { throw new Error('command not found'); })
        .mockImplementationOnce(() => { throw new Error('command not found'); });

      // When
      const result = checkGlabCli('/project');

      // Then
      expect(result).toMatchObject({ available: false, error: expect.stringContaining('not installed') });
    });
  });
});

describe('fetchAllPages', () => {
  it('If completed on page, return it as it is', () => {
    const items = [{ id: 1 }, { id: 2 }];
    mockExecFileSync.mockReturnValueOnce(JSON.stringify(items));

    const result = fetchAllPages<{ id: number }>('projects/:id/issues/1/notes', 100, 'test', '/project');

    expect(result).toEqual(items);
    expect(mockExecFileSync).toHaveBeenCalledTimes(1);
  });

  it('Get multiple pages', () => {
    const page1 = Array.from({ length: 100 }, (_, i) => ({ id: i }));
    const page2 = [{ id: 100 }, { id: 101 }];
    mockExecFileSync
      .mockReturnValueOnce(withGlabApiResponse(page1, 'projects/1/issues/1/notes?per_page=100&page=2'))
      .mockReturnValueOnce(withGlabApiResponse(page2));

    const result = fetchAllPages<{ id: number }>('projects/:id/issues/1/notes', 100, 'test', '/project');

    expect(result).toHaveLength(102);
    expect(mockExecFileSync).toHaveBeenCalledTimes(2);
  });

  it('Page parameters will grow correctly', () => {
    const page1 = Array.from({ length: 10 }, (_, i) => ({ id: i }));
    const page2 = [{ id: 10 }];
    mockExecFileSync
      .mockReturnValueOnce(withGlabApiResponse(page1, 'projects/1/test?per_page=10&page=2'))
      .mockReturnValueOnce(withGlabApiResponse(page2));

    fetchAllPages<{ id: number }>('projects/:id/test', 10, 'test', '/project');

    const call1 = mockExecFileSync.mock.calls[0]!;
    expect(getApiPath(call1)).toContain('page=1');
    const call2 = mockExecFileSync.mock.calls[1]!;
    expect(getApiPath(call2)).toContain('page=2');
  });

  it('Quit regardless of how many cases you have without pagination link', () => {
    const fullPage = Array.from({ length: 5 }, (_, index) => ({ id: index }));
    mockExecFileSync
      .mockReturnValueOnce(withGlabApiResponse(fullPage));

    const result = fetchAllPages<{ id: number }>('projects/:id/test', 5, 'test', '/project');

    expect(mockExecFileSync).toHaveBeenCalledTimes(1);
    expect(result).toEqual(fullPage);
  });

  it('If endpoint already has a query parameter, connect with &', () => {
    mockExecFileSync.mockReturnValueOnce(JSON.stringify([]));

    fetchAllPages<unknown>('projects/:id/test?sort=asc', 50, 'test', '/project');

    const call = mockExecFileSync.mock.calls[0]!;
    const apiPath = getApiPath(call);
    expect(apiPath).toContain('?sort=asc&per_page=50&page=1');
  });

  it('If you don’t have a query parameter in the endpoint?', () => {
    mockExecFileSync.mockReturnValueOnce(JSON.stringify([]));

    fetchAllPages<unknown>('projects/:id/test', 50, 'test', '/project');

    const call = mockExecFileSync.mock.calls[0]!;
    const apiPath = getApiPath(call);
    expect(apiPath).toContain('projects/:id/test?per_page=50&page=1');
  });

  it('Drop error with context for invalid JSON', () => {
    mockExecFileSync.mockReturnValueOnce('invalid');

    expect(() => fetchAllPages<unknown>('endpoint', 50, 'my context', '/project')).toThrow(
      'glab returned invalid JSON (my context)',
    );
  });

  it('cwd  execFileSync Pass to', () => {
    // Given
    mockExecFileSync.mockReturnValueOnce(JSON.stringify([]));

    // When
    fetchAllPages<unknown>('projects/:id/test', 50, 'test', '/worktree/clone');

    // Then
    const call = mockExecFileSync.mock.calls[0]!;
    expect(call[2]).toHaveProperty('cwd', '/worktree/clone');
  });

  it('on all pages when you get multiple pages cwd  execFileSync Pass to', () => {
    // Given
    const page1 = Array.from({ length: 10 }, (_, i) => ({ id: i }));
    const page2 = [{ id: 10 }];
    mockExecFileSync
      .mockReturnValueOnce(withGlabApiResponse(page1, 'projects/1/test?per_page=10&page=2'))
      .mockReturnValueOnce(withGlabApiResponse(page2));

    // When
    fetchAllPages<{ id: number }>('projects/:id/test', 10, 'test', '/worktree/clone');

    // Then
    for (const call of mockExecFileSync.mock.calls) {
      expect(call[2]).toHaveProperty('cwd', '/worktree/clone');
    }
  });

  it('Clear error if verbinization link goes beyond the limit', () => {
    let page = 1;
    mockExecFileSync.mockImplementation(() => {
      const response = withGlabApiResponse(
        [{ id: page }],
        `projects/1/test?per_page=1&page=${page + 1}`,
      );
      page += 1;
      return response;
    });

    expect(() => fetchAllPages<{ id: number }>('projects/:id/test', 1, 'test', '/project')).toThrow(
      'Pagination limit exceeded while fetching test (>100 pages)',
    );
  });
});
