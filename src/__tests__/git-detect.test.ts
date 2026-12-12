/**
 * Tests for git/detect module
 *
 * Tests VCS provider auto-detection from git remote URL.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockExecFileSync = vi.fn();
vi.mock('node:child_process', () => ({
  execFileSync: (...args: unknown[]) => mockExecFileSync(...args),
}));

import {
  detectVcsProvider,
  getRemoteHostname,
  getRemoteRepositoryIdentifiers,
} from '../infra/git/detect.js';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('getRemoteHostname — hostname extraction (indirect extractHostname tests)', () => {
  it('Extract host names from HTTPS URL', () => {
    // Given
    mockExecFileSync.mockReturnValue('https://gitlab.example.com/owner/repo.git\n');

    // When / Then
    expect(getRemoteHostname('/project')).toBe('gitlab.example.com');
  });

  it('Remove host name from HTTPS URL. git (without HTTPS URL. git)', () => {
    // Given
    mockExecFileSync.mockReturnValue('https://gitlab.example.com/owner/repo\n');

    // When / Then
    expect(getRemoteHostname('/project')).toBe('gitlab.example.com');
  });

  it('Extract host names from SSH URL', () => {
    // Given
    mockExecFileSync.mockReturnValue('git@gitlab.example.com:owner/repo.git\n');

    // When / Then
    expect(getRemoteHostname('/project')).toBe('gitlab.example.com');
  });

  it('Remove host names from SSH URL. git (without SSH URL. git)', () => {
    // Given
    mockExecFileSync.mockReturnValue('git@gitlab.example.com:owner/repo\n');

    // When / Then
    expect(getRemoteHostname('/project')).toBe('gitlab.example.com');
  });

  it('The host name is extracted from the HTTPS URL of gestu. com', () => {
    mockExecFileSync.mockReturnValue('https://github.com/owner/repo.git\n');
    expect(getRemoteHostname('/project')).toBe('github.com');
  });

  it('The host name is extracted from the Ghisub. com SSH URL', () => {
    mockExecFileSync.mockReturnValue('git@github.com:owner/repo.git\n');
    expect(getRemoteHostname('/project')).toBe('github.com');
  });

  it('The host name is extracted from the Gitab. com URL containing subgroups', () => {
    mockExecFileSync.mockReturnValue('https://gitlab.com/group/subgroup/repo.git\n');
    expect(getRemoteHostname('/project')).toBe('gitlab.com');
  });

  it('Extract host names from port-numbered HTTPS URL', () => {
    mockExecFileSync.mockReturnValue('https://gitlab.example.com:8443/owner/repo.git\n');
    expect(getRemoteHostname('/project')).toBe('gitlab.example.com');
  });

  it('If invalid string, return’undefined ’', () => {
    mockExecFileSync.mockReturnValue('not-a-url\n');
    expect(getRemoteHostname('/project')).toBeUndefined();
  });

  it('For empty string, return undefined', () => {
    mockExecFileSync.mockReturnValue('\n');
    expect(getRemoteHostname('/project')).toBeUndefined();
  });
});

describe('getRemoteHostname', () => {
  it('Pass cwd as an option for the Git command', () => {
    // Given
    mockExecFileSync.mockReturnValue('https://gitlab.example.com/owner/repo.git\n');

    // When
    getRemoteHostname('/my/project');

    // Then
    expect(mockExecFileSync).toHaveBeenNthCalledWith(
      1, 'git', ['remote', 'get-url', 'origin'], expect.objectContaining({ cwd: '/my/project' }),
    );
  });

  it('Returns undefined if gitdelog get-url origin fails', () => {
    // Given
    mockExecFileSync.mockImplementation(() => { throw new Error('not a git repository'); });

    // When
    const result = getRemoteHostname('/not-a-repo');

    // Then
    expect(result).toBeUndefined();
  });
});

describe('getRemoteRepositoryIdentifiers', () => {
  it.each([
    ['https://github.com/nrslib/takt.git\n', ['nrslib/takt', 'takt']],
    ['git@gitlab.com:group/subgroup/private-repo.git\n', ['group/subgroup/private-repo', 'private-repo']],
    ['ssh://git@gitlab.example.com/group/private-repo.git\n', ['group/private-repo', 'private-repo']],
    ['git@example.com:private-repo.git\n', ['private-repo']],
  ])('remote %s return the repository identifier from', (remote, expected) => {
    mockExecFileSync.mockReturnValue(remote);

    expect(getRemoteRepositoryIdentifiers('/project')).toEqual(expected);
  });

  it('Returns an empty array if it cannot be retrieved', () => {
    mockExecFileSync.mockImplementation(() => { throw new Error('not a repository'); });

    expect(getRemoteRepositoryIdentifiers('/project')).toEqual([]);
  });

  it('Returns an empty array if the request URL is unpased', () => {
    mockExecFileSync.mockReturnValue('not-a-url\n');

    expect(getRemoteRepositoryIdentifiers('/project')).toEqual([]);
  });
});

describe('detectVcsProvider', () => {
  describe('HTTPS URLs', () => {
    it('The HTTPSUR of giisbu. com returns ”gestiv.”', () => {
      // Given
      mockExecFileSync.mockReturnValue('https://github.com/org/repo.git\n');

      // When
      const result = detectVcsProvider();

      // Then
      expect(result).toBe('github');
    });

    it('Gitab. com’s HTTPS URL returns ”gitab”', () => {
      // Given
      mockExecFileSync.mockReturnValue('https://gitlab.com/org/repo.git\n');

      // When
      const result = detectVcsProvider();

      // Then
      expect(result).toBe('gitlab');
    });

    it('The HTTPS URL of an unknown host returns an undefined', () => {
      // Given
      mockExecFileSync.mockReturnValue('https://bitbucket.org/org/repo.git\n');

      // When
      const result = detectVcsProvider();

      // Then
      expect(result).toBeUndefined();
    });
  });

  describe('SSH URLs', () => {
    it('Ghisub. com SSH URL returns ”gestub”', () => {
      // Given
      mockExecFileSync.mockReturnValue('git@github.com:org/repo.git\n');

      // When
      const result = detectVcsProvider();

      // Then
      expect(result).toBe('github');
    });

    it('Gitab. com SSH URL returns ”gitab”', () => {
      // Given
      mockExecFileSync.mockReturnValue('git@gitlab.com:org/repo.git\n');

      // When
      const result = detectVcsProvider();

      // Then
      expect(result).toBe('gitlab');
    });

    it('The SSH URL of an unknown host returns undefined', () => {
      // Given
      mockExecFileSync.mockReturnValue('git@bitbucket.org:org/repo.git\n');

      // When
      const result = detectVcsProvider();

      // Then
      expect(result).toBeUndefined();
    });
  });

  describe('Self Host URL', () => {
    it('(GitLab of custom domain requires a clear definition in the configuration for undefined)', () => {
      // Given
      mockExecFileSync.mockReturnValue('https://git.company.com/org/repo.git\n');

      // When
      const result = detectVcsProvider();

      // Then
      expect(result).toBeUndefined();
    });

    it('The SSH URL of the custom domain returns undefined', () => {
      // Given
      mockExecFileSync.mockReturnValue('git@git.company.com:org/repo.git\n');

      // When
      const result = detectVcsProvider();

      // Then
      expect(result).toBeUndefined();
    });
  });

  describe('Error Case', () => {
    it('Returns undefined if gitdelog get-url origin fails', () => {
      // Given
      mockExecFileSync.mockImplementation(() => {
        throw new Error('fatal: not a git repository');
      });

      // When
      const result = detectVcsProvider();

      // Then
      expect(result).toBeUndefined();
    });

    it('If an empty output is used, return an undefined', () => {
      // Given
      mockExecFileSync.mockReturnValue('\n');

      // When
      const result = detectVcsProvider();

      // Then
      expect(result).toBeUndefined();
    });
  });

  describe('Command Argument', () => {
    it('Call gitrelog get-url origin correctly', () => {
      // Given
      mockExecFileSync.mockReturnValue('https://github.com/org/repo.git\n');

      // When
      detectVcsProvider();

      // Then
      expect(mockExecFileSync).toHaveBeenCalledWith(
        'git',
        ['remote', 'get-url', 'origin'],
        expect.any(Object),
      );
    });
  });

  describe('URL Variation', () => {
    it('You can also detect HTTPS URLs without .git prefixes', () => {
      // Given
      mockExecFileSync.mockReturnValue('https://github.com/org/repo\n');

      // When
      const result = detectVcsProvider();

      // Then
      expect(result).toBe('github');
    });

    it('Trim trailing space/ line changes', () => {
      // Given
      mockExecFileSync.mockReturnValue('  https://gitlab.com/org/repo.git  \n');

      // When
      const result = detectVcsProvider();

      // Then
      expect(result).toBe('gitlab');
    });
  });

  describe('cwd parameter', () => {
    it('cwd If you specify getRemoteHostname Passing to', () => {
      // Given
      mockExecFileSync.mockReturnValue('https://github.com/org/repo.git\n');

      // When
      const result = detectVcsProvider('/worktree/clone');

      // Then
      expect(result).toBe('github');
      expect(mockExecFileSync).toHaveBeenNthCalledWith(
        1, 'git', ['remote', 'get-url', 'origin'], expect.objectContaining({ cwd: '/worktree/clone' }),
      );
    });

    it('If cwd is not available, use process.cwd () as a fallback', () => {
      // Given
      mockExecFileSync.mockReturnValue('https://gitlab.com/org/repo.git\n');

      // When
      const result = detectVcsProvider();

      // Then
      expect(result).toBe('gitlab');
      expect(mockExecFileSync).toHaveBeenNthCalledWith(
        1, 'git', ['remote', 'get-url', 'origin'], expect.objectContaining({ cwd: process.cwd() }),
      );
    });

    it('If you pass the worktree path, it will be detected by the remote distribution of that repository', () => {
      // Given: Worktree for Self-StripLab
      mockExecFileSync.mockReturnValue('https://gitlab.company.com/org/repo.git\n');

      // When
      const result = detectVcsProvider('/tmp/worktree');

      // Then: Self Host is undefined
      expect(result).toBeUndefined();
      expect(mockExecFileSync).toHaveBeenNthCalledWith(
        1, 'git', ['remote', 'get-url', 'origin'], expect.objectContaining({ cwd: '/tmp/worktree' }),
      );
    });
  });
});
