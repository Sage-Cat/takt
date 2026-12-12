import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GitLabProvider } from '../infra/gitlab/GitLabProvider.js';
import { runMerge, resolveMergeSettings } from '../features/merge/index.js';
import { selectPullRequest } from '../features/merge/selection.js';

const mocks = vi.hoisted(() => ({ sync: vi.fn(), agent: vi.fn(), provider: vi.fn() }));
vi.mock('node:child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:child_process')>()), execFileSync: mocks.sync,
}));
vi.mock('../agents/agent-usecases.js', () => ({ executeAgent: mocks.agent }));
vi.mock('../infra/git/index.js', () => ({ getGitProvider: mocks.provider }));

const cwd = '/project';
const origin = 'https://gitlab.example/org/repo.git';
const mrEndpoint = 'projects/org%2Frepo/merge_requests/10';
const selectionText = 'Document only';
const provider = new GitLabProvider();
const executePrWorkflow = vi.fn();
const responses = new Map<string, unknown>();

function mr(number: number, overrides: Record<string, unknown> = {}) {
  return { id: 999, iid: number, project_id: 1, target_project_id: 1, source_project_id: 1,
    title: 'Guide Update', description: 'Update the usage procedure', changes_count: '1',
    state: 'opened', author: { username: 'alice' }, labels: ['documentation', 'ready'],
    source_branch: `docs/guide-${number}`, target_branch: 'main', draft: false,
    updated_at: '2026-10-19T00:00:00Z', ...overrides };
}

function setFiles(count: number): string[] {
  const files = Array.from({ length: count }, (_, index) => `docs/guide-${index}.md`);
  responses.set(mrEndpoint, mr(10, { changes_count: String(count) }));
  for (let offset = 0; offset <= count; offset += 100) {
    responses.set(`${mrEndpoint}/diffs?per_page=100&page=${offset / 100 + 1}`,
      files.slice(offset, offset + 100).map((new_path) => ({ new_path })));
  }
  return files;
}

function run(onSelectionResult = vi.fn()) {
  return runMerge({ projectCwd: cwd, settings: resolveMergeSettings(undefined),
    concurrency: 1, selectionText, onSelectionResult }, {
    listOpenPrNumbers: (projectCwd) => provider.listOpenPrNumbers(projectCwd),
    fetchPrListItem: (number, projectCwd) => provider.fetchPrListItem(number, projectCwd),
    executePrWorkflow,
  });
}

describe('GitLab merge selection data', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    responses.clear();
    responses.set(mrEndpoint, mr(10));
    responses.set(`${mrEndpoint}/diffs?per_page=100&page=1`, [{ new_path: 'docs/guide.md', diff: '+PRIVATE_DIFF' }]);
    responses.set('projects/org%2Frepo/merge_requests?state=opened&order_by=created_at&sort=asc&per_page=100&page=1', [{ iid: 10 }]);
    mocks.sync.mockImplementation((command: string, args: string[]) => {
      if (command === 'git') return origin;
      if (args[0] === 'config') return '';
      const endpoint = args.at(-1)!;
      if (!responses.has(endpoint)) throw new Error(`Unexpected API request: ${endpoint}`);
      const response = responses.get(endpoint);
      if (response instanceof Error) throw response;
      return JSON.stringify(response);
    });
    mocks.provider.mockReturnValue(provider);
    mocks.agent.mockResolvedValue({ status: 'done', structuredOutput: { selected: true, reason: 'Changes in documents only' } });
    executePrWorkflow.mockResolvedValue({ success: true, merged: true, outcome: 'merged' });
  });

  it.each([
    ['SCN-CODE-NEW-src-features-merge-selection-L34-P1', 'docs/guide.md', 'Update the usage procedure'],
    ['SCN-CODE-NEW-src-features-merge-selection-L34-N1', 'src/main.ts', 'Update the usage procedure'],
    ['SCN-CODE-NEW-src-features-merge-selection-L34-P2', 'docs/guide.md', null],
  ])('%s: iid Convert only the field specified to the judgment material', async (_scenario, path, description) => {
    responses.set(mrEndpoint, mr(10, { description }));
    responses.set(`${mrEndpoint}/diffs?per_page=100&page=1`, [{ new_path: path, diff: '+docs/guide.md' }]);
    expect(provider.fetchPrSelectionData(10, cwd)).toEqual({ number: 10, title: 'Guide Update', body: description ?? '', files: [path] });
    const candidate = provider.fetchPrListItem(10, cwd)!;
    expect(await selectPullRequest(candidate, selectionText, cwd, provider))
      .toEqual({ number: 10, selected: true, reason: 'Changes in documents only' });
    const prompt: string = mocks.agent.mock.calls[0]![1];
    expect(JSON.parse(prompt.slice(prompt.indexOf('{')))).toEqual({
      selectionText, title: 'Guide Update', body: description ?? '', labels: ['documentation', 'ready'],
      headBranch: 'docs/guide-10', baseBranch: 'main', files: [path],
    });
  });

  it.each([0, 99, 100, 101])('%s Get the path to the end of the page', (count) => {
    const files = setFiles(count);
    expect(provider.fetchPrSelectionData(10, cwd).files).toEqual(files);
    const apiCalls = mocks.sync.mock.calls.filter(([command, args]) => command === 'glab' && args[0] === 'api');
    expect(apiCalls.map(([, args]) => args)).toEqual([
      ['api', '--hostname', 'gitlab.example', mrEndpoint],
      ...Array.from({ length: Math.floor(count / 100) + 1 }, (_, index) =>
        ['api', '--hostname', 'gitlab.example', `${mrEndpoint}/diffs?per_page=100&page=${index + 1}`]),
    ]);
    for (const [, , options] of apiCalls) {
      expect(options).toMatchObject({ cwd, encoding: 'utf-8', maxBuffer: 16 * 1024 * 1024 });
    }
  });

  it.each(['', '1000+'])('I don’t know the exact number of cases changes_count=%j Contact Us', async (changes_count) => {
    responses.set(mrEndpoint, mr(10, { changes_count }));
    await expect(run()).rejects.toThrow();
    expect(mocks.agent).not.toHaveBeenCalled();
    expect(executePrWorkflow).not.toHaveBeenCalled();
  });

  it('SCN-CODE-NEW-Fiftys-somes-selection-L34-N2: Do not hand out a different MR response to the selection', async () => {
    const candidate = provider.fetchPrListItem(10, cwd)!;
    responses.set(mrEndpoint, mr(10, { iid: 11 }));
    expect(() => provider.fetchPrSelectionData(10, cwd)).toThrow();
    await expect(selectPullRequest(candidate, selectionText, cwd, provider)).rejects.toThrow();
    expect(mocks.agent).not.toHaveBeenCalled();
    expect(executePrWorkflow).not.toHaveBeenCalled();
  });

  it.each([{ target_project_id: 2 }, { title: undefined }, { description: 42 }])(
    'Unfair MR Details%j Contact Us', (overrides) => {
      responses.set(mrEndpoint, mr(10, overrides));
      expect(() => provider.fetchPrSelectionData(10, cwd)).toThrow();
    });

  it.each([{}, [{ diff: '+docs/guide.md' }], [{ new_path: '' }], [{ new_path: 42 }]].map((diffs) => ({ diffs })))(
    'Unfair diffs Reply$diffs not converting to normal file list', ({ diffs }) => {
      responses.set(`${mrEndpoint}/diffs?per_page=100&page=1`, diffs);
      expect(() => provider.fetchPrSelectionData(10, cwd)).toThrow();
    });

  it('If the first page of 101 is empty, we don’t use a partial list', async () => {
    setFiles(101);
    responses.set(`${mrEndpoint}/diffs?per_page=100&page=2`, []);
    await expect(run()).rejects.toThrow();
    expect(mocks.agent).not.toHaveBeenCalled();
    expect(executePrWorkflow).not.toHaveBeenCalled();
  });

  it('Do not try to fill the number of changes with a duplicate path', () => {
    setFiles(101);
    responses.set(`${mrEndpoint}/diffs?per_page=100&page=2`, [{ new_path: 'docs/guide-0.md' }]);
    expect(() => provider.fetchPrSelectionData(10, cwd)).toThrow();
  });

  it('Reject file list that exceeds the number of changes', () => {
    responses.set(mrEndpoint, mr(10, { changes_count: '0' }));
    expect(() => provider.fetchPrSelectionData(10, cwd)).toThrow();
  });

  it.each([mrEndpoint, `${mrEndpoint}/diffs?per_page=100&page=1`, `${mrEndpoint}/diffs?per_page=100&page=2`])(
    '%s Propagation of the get error', (endpoint) => {
      setFiles(101);
      const failure = new Error('API unavailable');
      responses.set(endpoint, failure);
      expect(() => provider.fetchPrSelectionData(10, cwd)).toThrow(failure);
    });

  it.each([true, false])('GitLab Determine all candidates and select them=%s reflects to notifications and targets', async (selected) => {
    responses.set('projects/org%2Frepo/merge_requests?state=opened&order_by=created_at&sort=asc&per_page=100&page=1', [{ iid: 10 }, { iid: 11 }]);
    responses.set('projects/org%2Frepo/merge_requests/11', mr(11, { title: 'Implementation' }));
    responses.set('projects/org%2Frepo/merge_requests/11/diffs?per_page=100&page=1', [{ new_path: 'src/main.ts' }]);
    mocks.agent.mockResolvedValueOnce({ status: 'done', structuredOutput: { selected, reason: 'Determination of documents' } })
      .mockResolvedValueOnce({ status: 'done', structuredOutput: { selected: false, reason: 'Includes implementation' } });
    const onSelectionResult = vi.fn();
    expect(await run(onSelectionResult)).toEqual({ processedCount: selected ? 1 : 0, mergedCount: selected ? 1 : 0, preparedCount: 0, exitCode: 0 });
    expect(mocks.agent).toHaveBeenCalledTimes(2);
    expect(onSelectionResult).toHaveBeenCalledExactlyOnceWith([
      { number: 10, selected, reason: 'Determination of documents' }, { number: 11, selected: false, reason: 'Includes implementation' },
    ]);
    expect(executePrWorkflow.mock.calls.map(([request]) => request.prNumber)).toEqual(selected ? [10] : []);
    if (selected) {
      expect(executePrWorkflow.mock.invocationCallOrder[0]).toBeGreaterThan(mocks.agent.mock.invocationCallOrder[1]!);
      expect(executePrWorkflow.mock.invocationCallOrder[0]).toBeGreaterThan(onSelectionResult.mock.invocationCallOrder[0]!);
    }
  });
});
