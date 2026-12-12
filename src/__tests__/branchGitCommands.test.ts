import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('node:child_process', () => ({
  execFileSync: vi.fn(),
}));

import { execFileSync } from 'node:child_process';
import { parseDistinctHashes, runGit } from '../infra/task/branchGitCommands.js';

const mockExecFileSync = vi.mocked(execFileSync);

describe('parseDistinctHashes', () => {
  it('should remove only consecutive duplicates', () => {
    // Given: Output containing continuous and unrecorded.
    const output = 'a\na\nb\nb\na\n';

    // When: Parsing hash
    const result = parseDistinctHashes(output);

    // Then: Removed only multiples
    expect(result).toEqual(['a', 'b', 'a']);
  });

  it('should return empty array when output is empty', () => {
    // Given: empty string
    const output = '';

    // When: Parsing hash
    const result = parseDistinctHashes(output);

    // Then: Returns an empty array
    expect(result).toEqual([]);
  });

  it('should trim each line and drop blank lines', () => {
    // Given: Output containing front and back space and empty lines
    const output = '  hash1  \n\n  hash2\n   \n';

    // When: Parsing hash
    const result = parseDistinctHashes(output);

    // Then: only left to trymed values
    expect(result).toEqual(['hash1', 'hash2']);
  });

  it('should return single hash as one-element array', () => {
    // Given: Single hash
    const output = 'single-hash';

    // When: Parsing hash
    const result = parseDistinctHashes(output);

    // Then: return as array
    expect(result).toEqual(['single-hash']);
  });
});

describe('runGit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should execute git command with expected options and trim output', () => {
    // Given: mock response for Git command
    mockExecFileSync.mockReturnValue('  abc123  \n' as never);

    // When: runGit
    const result = runGit('/repo', ['rev-parse', 'HEAD']);

    // Then: execFileSync is called with the correct argument,trim Returns the value
    expect(mockExecFileSync).toHaveBeenCalledWith('git', ['rev-parse', 'HEAD'], {
      cwd: '/repo',
      encoding: 'utf-8',
      stdio: 'pipe',
    });
    expect(result).toBe('abc123');
  });
});
