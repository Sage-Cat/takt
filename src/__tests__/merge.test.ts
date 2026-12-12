import { beforeEach, describe, expect, it, vi } from 'vitest';
import { executePrWorkflow as executeRealPrWorkflow, runLinkedMergeSafely, runMerge, resolveMergeSettings } from '../features/merge/index.js';
import type { SystemStepPrListItem } from '../core/workflow/system/system-step-services.js';

const mocks = vi.hoisted(() => ({ provider: vi.fn(), config: vi.fn(), details: vi.fn(), status: vi.fn(), agent: vi.fn(), selectionData: vi.fn(),
  confirm: vi.fn(), confirmWithCancel: vi.fn() }));
vi.mock('../agents/agent-usecases.js', () => ({ executeAgent: mocks.agent }));
vi.mock('../shared/prompt/index.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../shared/prompt/index.js')>()),
  confirm: mocks.confirm, confirmWithCancel: mocks.confirmWithCancel,
}));
vi.mock('../infra/git/index.js', () => ({ getGitProvider: mocks.provider }));
vi.mock('../infra/config/index.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()), resolveConfigValue: mocks.config,
}));

function pr(number: number, overrides: Partial<SystemStepPrListItem> = {}): SystemStepPrListItem {
  return { number, author: 'alice', labels: ['ready', 'automation'], base_branch: 'main',
    head_branch: `takt/${number}`, managed_by_takt: true, same_repository: true,
    draft: false, updated_at: '2026-10-05T12:00:00Z', ...overrides };
}

const listOpenPrNumbers = vi.fn();
const fetchPrListItem = vi.fn();
function setPrs(prs: SystemStepPrListItem[]): void {
  listOpenPrNumbers.mockReturnValue(prs.map((item) => item.number));
  fetchPrListItem.mockImplementation((number: number) => prs.find((item) => item.number === number));
}
const executePrWorkflow = vi.fn();
const dependencies = { listOpenPrNumbers, fetchPrListItem, executePrWorkflow };

function run(options: Record<string, unknown> = {}, config: Record<string, unknown> = {}) {
  return runMerge({ projectCwd: '/project', concurrency: 2,
    settings: resolveMergeSettings(config), ...options }, dependencies);
}

function processedNumbers(): number[] {
  return executePrWorkflow.mock.calls.map(([input]) => (input as { prNumber: number }).prNumber);
}

describe('Merge target selection and execution', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.confirm.mockResolvedValue(true);
    mocks.confirmWithCancel.mockResolvedValue({ kind: 'value', value: true });
    mocks.provider.mockReturnValue({ checkCliStatus: () => ({ available: true }),
      fetchPrDetails: mocks.details, fetchPrStatus: mocks.status, fetchPrSelectionData: mocks.selectionData });
    mocks.selectionData.mockImplementation((number: number) => ({ number, title: `PR ${number}`, body: 'Description', files: ['docs/guide.md'] }));
    mocks.agent.mockResolvedValue({ status: 'done', content: '', persona: 'selector', structuredOutput: { selected: true, reason: 'Fits the purpose' } });
    setPrs([pr(123), pr(456)]);
    executePrWorkflow.mockResolvedValue({ success: true, merged: true, outcome: 'merged' });
  });

  it('Use unset time2 for custom synchronization count', () => {
    expect(resolveMergeSettings(undefined).concurrency).toBe(2);
    expect(resolveMergeSettings({ concurrency: 5 }).concurrency).toBe(5);
  });

  it.each([2, 3, 4])('Number of running parallels%s Prioritize each PR workflow Pass to', async (concurrency) => {
    await run({ concurrency }, { concurrency: 7 });
    expect(executePrWorkflow).toHaveBeenCalledTimes(2);
    for (const [request] of executePrWorkflow.mock.calls) {
      expect(request.settings).toMatchObject({ concurrency });
    }
  });

  it('When specifying a number, execute only a specified PR without applying the incompatibility and draft exception', async () => {
    await run({ prNumber: 123, where: { author: 'other', draft: false } },
      { where: { labels: ['absent'] } });
    expect(processedNumbers()).toEqual([123]);
    expect(listOpenPrNumbers).not.toHaveBeenCalled();
    expect(fetchPrListItem).not.toHaveBeenCalled();
    expect(mocks.agent).not.toHaveBeenCalled();
    expect(mocks.selectionData).not.toHaveBeenCalled();
  });

  it('Do not rescan around open PR except for Drft-fork without conditions', async () => {
    setPrs([pr(123), pr(456, { draft: true }), pr(789, { same_repository: false })]);
    await run();
    expect(processedNumbers().sort()).toEqual([123]);
    expect(listOpenPrNumbers).toHaveBeenCalledOnce();
    expect(listOpenPrNumbers).toHaveBeenCalledWith('/project');
    expect(mocks.agent).not.toHaveBeenCalled();
    expect(mocks.selectionData).not.toHaveBeenCalled();
  });

  it('Take on number list to the specified provider', async () => {
    setPrs([]);
    mocks.provider.mockReturnValue({ listOpenPrNumbers, fetchPrListItem });
    expect(await runMerge({ projectCwd: '/project', concurrency: 1, settings: resolveMergeSettings(undefined) }))
      .toEqual({ processedCount: 0, mergedCount: 0, preparedCount: 0, exitCode: 0 });
    expect(listOpenPrNumbers).toHaveBeenCalledWith('/project');
  });

  it('Do not start details or workfrows if proviser is not equal to batch fetching', async () => {
    mocks.provider.mockReturnValue({});
    await expect(runMerge({ projectCwd: '/project', concurrency: 1,
      settings: resolveMergeSettings(undefined) })).rejects.toThrow('does not support bulk');
    expect(executePrWorkflow).not.toHaveBeenCalled();
  });

  it('The number list failed to start with the details of the previous line number or the workfrow', async () => {
    listOpenPrNumbers.mockImplementation(() => { throw new Error('page failed'); });
    await expect(run()).rejects.toThrow('page failed');
    expect(fetchPrListItem).not.toHaveBeenCalled();
    expect(executePrWorkflow).not.toHaveBeenCalled();
  });

  it('Count the details of a matter and continue processing PR', async () => {
    fetchPrListItem.mockImplementation((number: number) => {
      if (number === 123) throw new Error('details unavailable');
      return pr(number);
    });
    expect(await run()).toEqual({ processedCount: 2, mergedCount: 1, preparedCount: 0, exitCode: 1 });
    expect(processedNumbers()).toEqual([456]);
  });

  it('We’re going to have to do that. We’re going to do that', async () => {
    setPrs([pr(123), pr(456, { draft: true })]);
    await run({ includeDraft: true });
    expect(processedNumbers().sort()).toEqual([123, 456]);
  });

  it.each(['CLI', 'config'])('%s includeForks In the specification fork Same as repository Contact Us', async (source) => {
    setPrs([pr(123), pr(456, { same_repository: false })]);
    await run(source === 'CLI' ? { includeForks: true } : {}, source === 'config' ? { includeForks: true } : {});
    expect(processedNumbers()).toEqual([123, 456]);
  });

  it('We’re not going to do that', async () => {
    setPrs([pr(123), pr(456, { same_repository: false })]);
    await run({}, { where: { same_repository: false } });
    expect(processedNumbers()).toEqual([]);
  });

  it('Replace fork encapsulated and draft contains with cli conditions', async () => {
    setPrs([pr(123), pr(456, { same_repository: false }), pr(789, { draft: true })]);
    await run({ where: { author: 'alice' } }, { includeForks: true, includeDraft: true });
    expect(processedNumbers()).toEqual([123]);
  });

  it('Replace the whole configuration with a CLI condition for only includeForks', async () => {
    setPrs([pr(123), pr(456, { same_repository: false })]);
    await run({ includeForks: true }, { where: { author: 'absent' } });
    expect(processedNumbers()).toEqual([123, 456]);
  });

  it('Do not bypass the predefined draft condition alone', async () => {
    setPrs([pr(123), pr(456, { draft: true })]);
    await run({}, { where: { draft: true } });
    expect(processedNumbers()).toEqual([]);
    await run({}, { includeDraft: true, where: { draft: true } });
    expect(processedNumbers()).toEqual([456]);
  });

  it.each([
    ['author', { author: 'alice' }, { author: 'bob' }],
    ['labels', { labels: ['ready', 'automation'] }, { labels: ['ready'] }],
    ['base', { base_branch: 'main' }, { base_branch: 'release' }],
    ['head wildcard', { head_branch: 'takt/*' }, { head_branch: 'manual/fix' }],
    ['managed', { managed_by_takt: true }, { managed_by_takt: false }],
    ['repository', { same_repository: true }, { same_repository: false }],
  ])('%s Consistent in Conditions PR Run only', async (_name, where, mismatch) => {
    setPrs([pr(123), pr(456, mismatch)]);
    await run({ where });
    expect(processedNumbers()).toEqual([123]);
  });

  it('The CLI condition replaces the entire configuration and does not mix the unspecified items', async () => {
    setPrs([pr(123), pr(456, { author: 'bob', labels: ['different'] })]);
    await run({ where: { author: 'bob' } }, { where: { author: 'alice', labels: ['ready'], base_branch: 'release' } });
    expect(processedNumbers()).toEqual([456]);
  });

  it('If you’re using a CLI parameter, you can replace the whole configuration condition with only includeDraft', async () => {
    setPrs([pr(123), pr(456, { draft: true })]);
    await run({ includeDraft: true }, { where: { author: 'absent' } });
    expect(processedNumbers().sort()).toEqual([123, 456]);
  });

  it('Keep configuration conditions for only workingflow CLI specified', async () => {
    setPrs([pr(123), pr(456, { author: 'bob' })]);
    await run({ workflow: 'custom-review' }, { where: { author: 'bob' }, workflow: 'configured-review' });
    expect(processedNumbers()).toEqual([456]);
    expect(executePrWorkflow.mock.calls[0]?.[0]).toMatchObject({ workflow: 'custom-review' });
  });

  it('Use the set’s workflow ’if workingflow is omitted', async () => {
    await run({ prNumber: 123 }, { workflow: 'configured-review' });
    expect(executePrWorkflow.mock.calls[0]?.[0]).toMatchObject({ workflow: 'configured-review' });
  });

  it('Start parallel to configuration and do not stop post-recorded PR with one exception', async () => {
    setPrs([pr(123), pr(456), pr(789)]);
    const releases: Array<() => void> = [];
    let active = 0;
    let maxActive = 0;
    executePrWorkflow.mockImplementation(({ prNumber }: { prNumber: number }) => new Promise((resolve, reject) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      releases.push(() => {
        active -= 1;
        if (prNumber === 123) reject(new Error('PR failed'));
        else resolve({ success: true, merged: true, outcome: 'merged' });
      });
    }));
    const running = run();
    await vi.waitFor(() => expect(releases).toHaveLength(2));
    expect(active).toBe(2);
    releases[0]!();
    await vi.waitFor(() => expect(releases).toHaveLength(3));
    releases[1]!();
    releases[2]!();
    const result = await running;
    expect(maxActive).toBe(2);
    expect(processedNumbers().sort()).toEqual([123, 456, 789]);
    expect(result).toMatchObject({ processedCount: 3, mergedCount: 2, preparedCount: 0, exitCode: 1 });
  });

  it.each([
    ['All Merges', [true, true], 2, 0],
    ['Unmarried', [true, false], 1, 1],
    ['Comments workflow Normal End', [false, false], 0, 1],
  ] as const)('%s Returns the actual number of merges and end codes', async (_name, outcomes, mergedCount, exitCode) => {
    for (const merged of outcomes) executePrWorkflow.mockResolvedValueOnce({ success: merged, merged, outcome: merged ? 'merged' : 'unresolved' });
    expect(await run()).toMatchObject({ processedCount: 2, mergedCount, exitCode });
  });

  it.each([true, false])('3 Contact Us PR123 merged=%s scaling and processing subsequently', async (merged) => {
    setPrs([pr(123), pr(456), pr(789)]);
    executePrWorkflow.mockImplementation(async ({ prNumber }: { prNumber: number }) => ({
      success: prNumber === 123 ? merged : true,
      merged: prNumber === 123 ? merged : true, outcome: prNumber === 123 && !merged ? 'unresolved' : 'merged',
    }));
    expect(await run()).toEqual({ processedCount: 3, mergedCount: merged ? 3 : 2, preparedCount: 0, exitCode: merged ? 0 : 1 });
    expect(processedNumbers()).toEqual([123, 456, 789]);
  });

  it('If the object is zero, it doesn’t start and it’s finished', async () => {
    setPrs([]);
    expect(await run()).toMatchObject({ processedCount: 0, mergedCount: 0, preparedCount: 0, exitCode: 0 });
    expect(executePrWorkflow).not.toHaveBeenCalled();
  });

  it('If text specified, pass mechanical conditions and execute only PR selected by AI', async () => {
    setPrs([pr(10), pr(11), pr(12, { draft: true }), pr(13, { same_repository: false }), pr(14, { author: 'bob' })]);
    mocks.agent.mockResolvedValueOnce({ status: 'done', structuredOutput: { selected: true, reason: 'Document Change' } })
      .mockResolvedValueOnce({ status: 'done', structuredOutput: { selected: false, reason: 'Includes implementation' } });
    expect(await run({ selectionText: 'Document only', where: { author: 'alice' } }))
      .toEqual({ processedCount: 1, mergedCount: 1, preparedCount: 0, exitCode: 0 });
    expect(mocks.selectionData.mock.calls.map(([number]) => number)).toEqual([10, 11]);
    expect(mocks.agent).toHaveBeenCalledTimes(2);
    expect(processedNumbers()).toEqual([10]);
  });

  it('Keep selections for settings when only text is specified', async () => {
    setPrs([pr(10), pr(11, { author: 'bob' })]);
    await run({ selectionText: 'Document only' }, { where: { author: 'bob' } });
    expect(mocks.selectionData.mock.calls.map(([number]) => number)).toEqual([11]);
    expect(processedNumbers()).toEqual([11]);
  });

  it('Text specified CLI conditions replace entire configuration conditions', async () => {
    setPrs([pr(10), pr(11, { author: 'bob', labels: [] })]);
    await run({ selectionText: 'Document only', where: { author: 'bob' } }, { where: { author: 'alice', labels: ['ready'] } });
    expect(mocks.selectionData.mock.calls.map(([number]) => number)).toEqual([11]);
    expect(processedNumbers()).toEqual([11]);
  });

  it('Even if text specified, apply the include option and then pass it to AI', async () => {
    setPrs([pr(10, { draft: true }), pr(11, { same_repository: false })]);
    await run({ selectionText: 'Document only', includeDraft: true, includeForks: true });
    expect(mocks.selectionData.mock.calls.map(([number]) => number)).toEqual([10, 11]);
    expect(processedNumbers()).toEqual([10, 11]);
  });

  it('Let’s go ahead and run this', async () => {
    const initialPrs = [pr(10), pr(11), pr(12)];
    const latestPrs = new Map([
      [10, pr(10, { draft: true })],
      [11, pr(11, { labels: [] })],
      [12, pr(12)],
    ]);
    const fetchCounts = new Map<number, number>();
    const events: string[] = [];
    setPrs(initialPrs);
    fetchPrListItem.mockImplementation((number: number) => {
      const count = (fetchCounts.get(number) ?? 0) + 1;
      fetchCounts.set(number, count);
      events.push(`fetch:${number}:${count}`);
      return count === 1 ? initialPrs.find((item) => item.number === number) : latestPrs.get(number);
    });
    mocks.agent.mockImplementation(async () => {
      events.push('judge');
      return { status: 'done', structuredOutput: { selected: true, reason: 'Document Change' } };
    });
    executePrWorkflow.mockImplementation(async ({ prNumber }: { prNumber: number }) => {
      events.push(`execute:${prNumber}`);
      return { success: true, merged: true, outcome: 'merged' };
    });

    const onSelectionResult = vi.fn();
    await run({ selectionText: 'Document only', where: { labels: ['ready'] }, onSelectionResult });

    expect(processedNumbers()).toEqual([12]);
    expect(onSelectionResult).toHaveBeenCalledWith([
      { number: 10, selected: false, reason: 'Document Change' },
      { number: 11, selected: false, reason: 'Document Change' },
      { number: 12, selected: true, reason: 'Document Change' },
    ]);
    expect(events).toEqual([
      'fetch:10:1', 'judge', 'fetch:11:1', 'judge', 'fetch:12:1', 'judge',
      'fetch:10:2', 'fetch:11:2', 'fetch:12:2', 'execute:12',
    ]);
  });

  it.each([
    { change: 'draft Entity', where: {}, latestPr: pr(456, { draft: true }) },
    { change: 'base Change', where: { base_branch: 'main' }, latestPr: pr(456, { base_branch: 'develop' }) },
    { change: 'Remove management markers', where: { managed_by_takt: true }, latestPr: pr(456, { managed_by_takt: false }) },
    { change: 'close Okay', where: {}, latestPr: undefined },
  ])('Selected PR when re-acquiring details$change And if I fail, I’ll inform you of my exception', async ({ where, latestPr }) => {
    const initialPrs = [pr(123), pr(456), pr(789)];
    const fetchCounts = new Map<number, number>();
    const events: string[] = [];
    setPrs(initialPrs);
    fetchPrListItem.mockImplementation((number: number) => {
      const count = (fetchCounts.get(number) ?? 0) + 1;
      fetchCounts.set(number, count);
      events.push(`fetch:${number}:${count}`);
      if (count === 1) return initialPrs.find((item) => item.number === number);
      return number === 456 ? latestPr : initialPrs.find((item) => item.number === number);
    });
    let judgmentIndex = 0;
    mocks.agent.mockImplementation(async () => {
      const candidate = initialPrs[judgmentIndex]!;
      judgmentIndex += 1;
      events.push(`judge:${candidate.number}`);
      return { status: 'done', structuredOutput: {
        selected: candidate.number !== 789, reason: 'Document Change',
      } };
    });
    const onSelectionResult = vi.fn(() => { events.push('report'); });
    executePrWorkflow.mockImplementation(async ({ prNumber }: { prNumber: number }) => {
      events.push(`execute:${prNumber}`);
      return { success: true, merged: true, outcome: 'merged' };
    });

    await run({ selectionText: 'Document only', where, onSelectionResult });

    expect(processedNumbers()).toEqual([123]);
    expect(onSelectionResult).toHaveBeenCalledWith([
      { number: 123, selected: true, reason: 'Document Change' },
      { number: 456, selected: false, reason: 'Document Change' },
      { number: 789, selected: false, reason: 'Document Change' },
    ]);
    expect(events).toEqual([
      'fetch:123:1', 'judge:123', 'fetch:456:1', 'judge:456', 'fetch:789:1', 'judge:789',
      'fetch:123:2', 'fetch:456:2', 'report', 'execute:123',
    ]);
  });

  it.each([false, true])('It’s the only one AI Selected PR when reacquiring draft=%s If it is reflected in the number of notifications and processing', async (draft) => {
    setPrs([pr(456)]);
    fetchPrListItem.mockReturnValueOnce(pr(456)).mockReturnValueOnce(pr(456, { draft }));
    const onSelectionResult = vi.fn();

    expect(await run({ selectionText: 'Document only', onSelectionResult }))
      .toEqual({ processedCount: draft ? 0 : 1, mergedCount: draft ? 0 : 1, preparedCount: 0, exitCode: 0 });
    expect(onSelectionResult).toHaveBeenCalledWith([
      { number: 456, selected: !draft, reason: 'Fits the purpose' },
    ]);
    expect(processedNumbers()).toEqual(draft ? [] : [456]);
  });

  it('Do not start in hewflow after text selection is failed', async () => {
    const initialPrs = [pr(123), pr(456)];
    const fetchCounts = new Map<number, number>();
    setPrs(initialPrs);
    fetchPrListItem.mockImplementation((number: number) => {
      const count = (fetchCounts.get(number) ?? 0) + 1;
      fetchCounts.set(number, count);
      if (number === 456 && count === 2) throw new Error('latest details unavailable');
      return initialPrs.find((item) => item.number === number);
    });

    await expect(run({ selectionText: 'Document only' })).rejects.toThrow('latest details unavailable');

    expect(executePrWorkflow).not.toHaveBeenCalled();
  });

  it('We’ll start the workflow after all the candidates have been judged and the result notifications are completed', async () => {
    const events: string[] = [];
    mocks.agent.mockImplementation(async () => {
      events.push('judge');
      expect(executePrWorkflow).not.toHaveBeenCalled();
      return { status: 'done', structuredOutput: { selected: true, reason: 'Document Change' } };
    });
    const onSelectionResult = vi.fn(() => { events.push('report'); });
    executePrWorkflow.mockImplementation(async () => { events.push('execute'); return { success: true, merged: true, outcome: 'merged' }; });
    await run({ selectionText: 'Document only', onSelectionResult });
    expect(events).toEqual(['judge', 'judge', 'report', 'execute', 'execute']);
    expect(onSelectionResult).toHaveBeenCalledWith([
      { number: 123, selected: true, reason: 'Document Change' },
      { number: 456, selected: true, reason: 'Document Change' },
    ]);
    expect(mocks.confirm).not.toHaveBeenCalled();
    expect(mocks.confirmWithCancel).not.toHaveBeenCalled();
  });

  it('Unprocess all PRs even if they fail after selecting a leading candidate', async () => {
    mocks.agent.mockResolvedValueOnce({ status: 'done', structuredOutput: { selected: true, reason: 'Document Change' } })
      .mockRejectedValueOnce(new Error('provider failed'));
    const onSelectionResult = vi.fn();
    await expect(run({ selectionText: 'Document only', onSelectionResult })).rejects.toThrow();
    expect(mocks.agent).toHaveBeenCalledTimes(2);
    expect(executePrWorkflow).not.toHaveBeenCalled();
    expect(onSelectionResult).not.toHaveBeenCalled();
  });

  it('Unprocess all PR even if the ingredient has failed after the preselecting', async () => {
    mocks.selectionData.mockImplementation((number: number) => {
      if (number === 456) throw new Error('files unavailable');
      return { number, title: 'Document Update', body: 'Usage Procedure', files: ['docs/guide.md'] };
    });
    const onSelectionResult = vi.fn();
    await expect(run({ selectionText: 'Document only', onSelectionResult })).rejects.toThrow();
    expect(mocks.agent).toHaveBeenCalledOnce();
    expect(executePrWorkflow).not.toHaveBeenCalled();
    expect(onSelectionResult).not.toHaveBeenCalled();
  });

  it('Do not run forwardline PR on text-specified subsequent P-Detailing failed', async () => {
    fetchPrListItem.mockImplementation((number: number) => {
      if (number === 456) throw new Error('details unavailable');
      return pr(number);
    });
    await expect(run({ selectionText: 'Document only' })).rejects.toThrow();
    expect(executePrWorkflow).not.toHaveBeenCalled();
  });

  it('If AI eliminates all candidates, the process ends normally at 0 and informs them of the exception', async () => {
    mocks.agent.mockResolvedValue({ status: 'done', structuredOutput: { selected: false, reason: 'Includes implementation' } });
    const onSelectionResult = vi.fn();
    expect(await run({ selectionText: 'Document only', onSelectionResult }))
      .toEqual({ processedCount: 0, mergedCount: 0, preparedCount: 0, exitCode: 0 });
    expect(executePrWorkflow).not.toHaveBeenCalled();
    expect(onSelectionResult).toHaveBeenCalledWith([
      { number: 123, selected: false, reason: 'Includes implementation' },
      { number: 456, selected: false, reason: 'Includes implementation' },
    ]);
  });

  it('If you’re a mechanical candidate, you’re not going to call text, but you’re not going to call AI', async () => {
    setPrs([pr(10, { draft: true }), pr(11, { same_repository: false })]);
    expect(await run({ selectionText: 'Document only' })).toEqual({ processedCount: 0, mergedCount: 0, preparedCount: 0, exitCode: 0 });
    expect(mocks.selectionData).not.toHaveBeenCalled();
    expect(mocks.agent).not.toHaveBeenCalled();
    expect(executePrWorkflow).not.toHaveBeenCalled();
  });

  it('We’re not going to do that. We’re not going to do that', async () => {
    setPrs([pr(10), pr(11), pr(12)]);
    const releases: Array<() => void> = [];
    let active = 0;
    let maxActive = 0;
    executePrWorkflow.mockImplementation(({ prNumber }: { prNumber: number }) => new Promise((resolve) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      releases.push(() => { active -= 1; resolve({ success: prNumber !== 10, merged: prNumber !== 10, outcome: prNumber === 10 ? 'unresolved' : 'merged' }); });
    }));
    const running = run({ selectionText: 'Document only' });
    await vi.waitFor(() => expect(releases).toHaveLength(2));
    releases[0]!();
    await vi.waitFor(() => expect(releases).toHaveLength(3));
    releases[1]!();
    releases[2]!();
    expect(await running).toEqual({ processedCount: 3, mergedCount: 2, preparedCount: 0, exitCode: 1 });
    expect(mocks.agent).toHaveBeenCalledTimes(3);
    expect(maxActive).toBe(2);
    expect(processedNumbers()).toEqual([10, 11, 12]);
  });

  it('We’re going to have to do something about this', () => {
    expect(resolveMergeSettings(undefined)).toMatchObject({ workflow: 'merge-review-fix-simple', prepareWorkflow: 'merge-prepare', method: 'squash', autoStart: false, includeDraft: false,
      includeForks: false, threatCheckMaxDiffBytes: 200_000 });
  });

  it('If autostart is fixed and invalid, neither support nor PR workflow start', async () => {
    await runLinkedMergeSafely('/project', 'https://github.com/org/repo/pull/123');
    expect(mocks.config).toHaveBeenCalledWith('/project', 'merge');
    expect(mocks.provider).not.toHaveBeenCalled();
  });

  it('If autostart PR URL is invalid, quit without selecting another PR', async () => {
    mocks.config.mockReturnValue({ autoStart: true });
    await runLinkedMergeSafely('/project', 'https://github.com/org/repo/pull/0');
    expect(mocks.provider).not.toHaveBeenCalled();
  });

  const request = { projectCwd: '/project', prNumber: 123, workflow: 'merge-review',
    settings: resolveMergeSettings(undefined) };

  it('Deny the required CLI for PR before cloneting', async () => {
    mocks.provider.mockReturnValue({ checkCliStatus: () => ({ available: false, error: 'CLI unavailable' }) });
    await expect(executeRealPrWorkflow(request)).rejects.toThrow('CLI unavailable');
    expect(mocks.details).not.toHaveBeenCalled();
  });

  it('Do not deal successfully with unrecognized extensions for getting PR state', async () => {
    mocks.provider.mockReturnValue({ checkCliStatus: () => ({ available: true }) });
    await expect(executeRealPrWorkflow(request)).rejects.toThrow('does not support');
  });

  it('If the meta data you got is different PR, don’t start it with that header', async () => {
    mocks.details.mockResolvedValue({ number: 456 });
    await expect(executeRealPrWorkflow(request)).rejects.toThrow('different PR');
    expect(mocks.status).not.toHaveBeenCalled();
  });
});

// Preparation success is independent of whether a PR was merged.
it('returns zero for completed preparation and counts only prepared workflows', async () => {
  const result = await runMerge({ projectCwd: '/project', prNumber: 123, concurrency: 1,
    settings: resolveMergeSettings(undefined), workflow: 'merge-prepare' }, {
    listOpenPrNumbers: () => [], fetchPrListItem: () => undefined,
    executePrWorkflow: async () => ({ success: true, merged: false, outcome: 'prepared' }),
  });
  expect(result).toEqual({ processedCount: 1, mergedCount: 0, preparedCount: 1, exitCode: 0 });
});
