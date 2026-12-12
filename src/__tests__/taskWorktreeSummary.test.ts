import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('node:child_process', () => ({
  execFileSync: vi.fn(),
}));

import { execFileSync } from 'node:child_process';
import { collectTaskWorktreeSummary } from '../features/tasks/list/taskWorktreeSummary.js';

const mockExecFileSync = vi.mocked(execFileSync);

beforeEach(() => {
  vi.clearAllMocks();
  mockExecFileSync.mockImplementation((_command, args) => {
    const gitArgs = args as string[];
    if (gitArgs[0] === 'status') {
      return ' M src/work.ts\nA  src/staged.ts\n?? evidence.md\n';
    }
    if (gitArgs[0] === 'show-ref') {
      return 'refs/heads/verified\n';
    }
    if (gitArgs[0] === 'diff' && gitArgs.includes('--cached')) {
      return ' src/staged.ts | 1 +\n';
    }
    if (gitArgs[0] === 'diff' && gitArgs.includes('refs/heads/main...refs/heads/takt/fix')) {
      return ' src/committed.ts | 2 +-\n';
    }
    if (gitArgs[0] === 'diff') {
      return ' src/work.ts | 1 +\n';
    }
    return '';
  });
});

describe('task worktree summary', () => {
  it('We’re going to go through all of the links in the list', () => {
    const result = collectTaskWorktreeSummary('/worktree', 'main', 'takt/fix');

    expect(result.files).toEqual(expect.arrayContaining(['src/staged.ts', 'src/work.ts', 'evidence.md']));
    expect(result.files).toHaveLength(3);
    expect(result.text).toContain('src/committed.ts');
    expect(result.text).toContain('src/staged.ts');
    expect(result.text).toContain('src/work.ts');
    expect(result.text).toContain('evidence.md');
  });

  it('Do not run add, include,fetch, and splash while collecting for view', () => {
    collectTaskWorktreeSummary('/worktree', 'main', 'takt/fix');

    const commands = mockExecFileSync.mock.calls.map(([, args]) => args as string[]);
    expect(commands.every((args) => !['add', 'commit', 'fetch', 'push'].includes(args[0]!))).toBe(true);
  });

  it('If you don’t have a base ref, you’re going to have to remove only an empty diff and keep the work tree abstract', () => {
    mockExecFileSync.mockImplementation((_command, args) => {
      const gitArgs = args as string[];
      if (gitArgs[0] === 'status') {
        return ' M src/work.ts\nA  src/staged.ts\n?? evidence.md\n';
      }
      if (gitArgs[0] === 'show-ref') {
        const error = new Error('missing base ref') as Error & { status: number };
        error.status = 1;
        throw error;
      }
      if (gitArgs[0] === 'diff' && gitArgs.includes('--cached')) {
        return ' src/staged.ts | 1 +\n';
      }
      if (gitArgs[0] === 'diff') {
        return ' src/work.ts | 1 +\n';
      }
      return '';
    });

    const result = collectTaskWorktreeSummary('/worktree', 'missing-base', 'takt/fix');

    expect(result.text).toContain('src/staged.ts');
    expect(result.text).toContain('src/work.ts');
    expect(result.text).toContain('evidence.md');
    expect(result.files).toEqual(expect.arrayContaining(['src/staged.ts', 'src/work.ts', 'evidence.md']));
    expect(mockExecFileSync).toHaveBeenCalledWith(
      'git',
      ['show-ref', '--verify', '--quiet', 'refs/heads/missing-base'],
      expect.objectContaining({ cwd: '/worktree' }),
    );
  });

  it('Refspec or Git option will not be accepted as banch ref', () => {
    expect(() => collectTaskWorktreeSummary('/worktree', 'main', '--output=/tmp/summary')).toThrow();
  });

  it('If you don’t want to do that, then you’re going to have to do the same thing', () => {
    mockExecFileSync.mockImplementation((_command, args) => {
      const gitArgs = args as string[];
      if (gitArgs[0] === 'status') {
        return '';
      }
      if (gitArgs[0] === 'show-ref') {
        const error = new Error('git repository unavailable') as Error & { status: number };
        error.status = 128;
        throw error;
      }
      return '';
    });

    expect(() => collectTaskWorktreeSummary('/worktree', 'main', 'takt/fix'))
      .toThrow('git repository unavailable');
  });
});
