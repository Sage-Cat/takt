import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runMerge, resolveMergeSettings } from '../features/merge/index.js';
import type { PrListItem } from '../infra/git/types.js';

const mocks = vi.hoisted(() => ({ provider: vi.fn(), agent: vi.fn() }));
vi.mock('../infra/git/index.js', () => ({ getGitProvider: mocks.provider }));
vi.mock('../agents/agent-usecases.js', () => ({ executeAgent: mocks.agent }));

const candidate: PrListItem = {
  number: 10, author: 'alice', labels: ['documentation', 'ready'], base_branch: 'main',
  head_branch: 'docs/guide', managed_by_takt: false, same_repository: true,
  draft: false, updated_at: '2026-10-14T00:00:00Z',
};
const selectionText = 'Document only';
const files = Array.from({ length: 101 }, (_, index) => `docs/guide-${index}.md`);
const fetchPrSelectionData = vi.fn();
const executePrWorkflow = vi.fn();

function run() {
  const options = { projectCwd: '/project', concurrency: 1, selectionText,
    settings: resolveMergeSettings(undefined) };
  return runMerge(options, {
    listOpenPrNumbers: () => [10], fetchPrListItem: () => ({ ...candidate, labels: [...candidate.labels] }),
    executePrWorkflow,
  });
}

describe('Merge AI selection decisions', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.provider.mockReturnValue({ fetchPrSelectionData });
    fetchPrSelectionData.mockReturnValue({ number: 10, title: 'Renewal of the guide', body: 'PR #10 Follow Us', files: [...files],
      patch: 'PRIVATE_DIFF_BODY', comments: ['PRIVATE_REVIEW_COMMENT'] });
    executePrWorkflow.mockResolvedValue({ success: true, merged: true, outcome: 'merged' });
    mocks.agent.mockResolvedValue({ persona: 'selector', status: 'done', content: '',
      structuredOutput: { selected: true, reason: 'Changes in documents only' } });
  });

  it.each([true, false])('Structured selected=%s Determine the target', async (selected) => {
    mocks.agent.mockResolvedValue({ status: 'done', content: selected ? 'I’d like you to remove it' : 'Please select',
      structuredOutput: { selected, reason: selected ? 'Determination of documents' : '' } });
    expect(await run()).toEqual({ processedCount: selected ? 1 : 0, mergedCount: selected ? 1 : 0, preparedCount: 0, exitCode: 0 });
    expect(mocks.agent).toHaveBeenCalledOnce();
    expect(executePrWorkflow).toHaveBeenCalledTimes(selected ? 1 : 0);
    if (selected) expect(executePrWorkflow.mock.calls[0]?.[0]).toMatchObject({ prNumber: 10 });
  });

  it('Only the title, the text, the label, the branches and all the paths pass as a test material', async () => {
    await run();
    expect(fetchPrSelectionData).toHaveBeenCalledWith(10, '/project');
    expect(mocks.agent).toHaveBeenCalledOnce();
    const [, prompt, options] = mocks.agent.mock.calls[0]!;
    const payload: unknown = JSON.parse(prompt.slice(prompt.indexOf('{')));
    expect(payload).toEqual({
      selectionText,
      title: 'Renewal of the guide',
      body: 'PR #10 Follow Us',
      labels: candidate.labels,
      headBranch: candidate.head_branch,
      baseBranch: candidate.base_branch,
      files,
    });
    expect(payload).toHaveProperty('body', 'PR #10 Follow Us');
    expect(payload).not.toHaveProperty('number');
    expect(options).toMatchObject({ cwd: '/project', projectCwd: '/project', allowedTools: [], permissionMode: 'readonly',
      outputSchema: expect.objectContaining({ type: 'object' }) });
  });

  it.each([
    undefined, null, {}, 'selected=true', { selected: 'true', reason: 'Document' },
    { selected: true }, { selected: true, reason: '' }, { selected: true, reason: '   ' },
  ])('Invalid structure detection%j Defend without substitute for natural text', async (structuredOutput) => {
    mocks.agent.mockResolvedValue({ status: 'done', content: '{"selected":true,"reason":"Document"}', structuredOutput });
    await expect(run()).rejects.toThrow();
    expect(mocks.agent).toHaveBeenCalledOnce();
    expect(executePrWorkflow).not.toHaveBeenCalled();
  });

  it.each([
    { status: 'error', error: 'provider failed' },
    { status: 'blocked' },
    { status: 'done', error: 'provider failed' },
  ])('Failure response with valid judgment%j But not run', async (failure) => {
    mocks.agent.mockResolvedValue({ ...failure, structuredOutput: { selected: true, reason: 'Document' } });
    await expect(run()).rejects.toThrow();
    expect(mocks.agent).toHaveBeenCalledOnce();
    expect(executePrWorkflow).not.toHaveBeenCalled();
  });

  it('Do not change provider exception to all selections', async () => {
    mocks.agent.mockRejectedValue(new Error('provider unavailable'));
    await expect(run()).rejects.toThrow();
    expect(mocks.agent).toHaveBeenCalledOnce();
    expect(executePrWorkflow).not.toHaveBeenCalled();
  });

  it('Do not start either AI or Workflow in fetching materials', async () => {
    fetchPrSelectionData.mockImplementation(() => { throw new Error('files unavailable'); });
    await expect(run()).rejects.toThrow();
    expect(mocks.agent).not.toHaveBeenCalled();
    expect(executePrWorkflow).not.toHaveBeenCalled();
  });

  it('We don’t have the ability to get the selection material', async () => {
    mocks.provider.mockReturnValue({});
    await expect(run()).rejects.toThrow();
    expect(mocks.agent).not.toHaveBeenCalled();
    expect(executePrWorkflow).not.toHaveBeenCalled();
  });

});
