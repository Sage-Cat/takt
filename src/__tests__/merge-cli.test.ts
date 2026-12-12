import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { runMerge, resolveMergeSettings, ui, resolveConfigValue } = vi.hoisted(() => ({
  runMerge: vi.fn(), resolveMergeSettings: vi.fn(), resolveConfigValue: vi.fn(),
  ui: { info: vi.fn(), success: vi.fn(), warn: vi.fn(), error: vi.fn(), status: vi.fn() },
}));
vi.mock('../app/cli/initialization.js', () => ({
  getCliExecutionContext: () => ({ cwd: '/project' }),
  assertConfigDirsDoNotCollide: vi.fn(),
  initializeCliExecutionContext: vi.fn(async () => undefined),
}));
vi.mock('../app/cli/updateCheck.js', () => ({ runUpdateCheck: vi.fn(async () => undefined) }));
vi.mock('../infra/config/index.js', () => ({ resolveConfigValue }));
vi.mock('../features/merge/index.js', () => ({ runMerge, resolveMergeSettings }));
vi.mock('../shared/ui/index.js', () => ui);
vi.mock('../shared/i18n/index.js', () => ({
  getLabel: (key: string, _language: string, values?: Record<string, string>) => `${key} ${JSON.stringify(values)}`,
}));

import '../app/cli/commands.js';
import { program } from '../app/cli/program.js';

function mergeCommand() {
  const command = program.commands.find((candidate) => candidate.name() === 'merge');
  if (!command) throw new Error('takt merge is not registered');
  command.exitOverride();
  command.configureOutput({ writeErr: () => {} });
  return command;
}

const previousExitCode = process.exitCode;

describe('takt merge CLI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.exitCode = undefined;
    const config: Record<string, unknown> = { language: 'en', concurrency: 3 };
    resolveConfigValue.mockImplementation((_cwd: string, key: string) => config[key]);
    resolveMergeSettings.mockReturnValue({ workflow: 'merge-review-fix-simple', method: 'squash', concurrency: 4, autoStart: false, includeDraft: false });
    runMerge.mockResolvedValue({ processedCount: 2, mergedCount: 2, preparedCount: 0, exitCode: 0 });
    const command = program.commands.find((candidate) => candidate.name() === 'merge');
    for (const option of command?.options ?? []) {
      command!.setOptionValueWithSource(option.attributeName(), option.defaultValue, 'default');
    }
  });
  afterEach(() => { process.exitCode = previousExitCode; });

  it('Start the batch process with a number omitted and pass in the control setting', async () => {
    await mergeCommand().parseAsync([], { from: 'user' });
    expect(runMerge).toHaveBeenCalledOnce();
    expect(runMerge.mock.calls[0]?.[0]).toMatchObject({ projectCwd: '/project', concurrency: 4 });
    expect(process.exitCode).toBe(0);
  });

  it('Prefer CLL security to the current settings', async () => {
    await mergeCommand().parseAsync(['--concurrency', '5'], { from: 'user' });
    expect(runMerge.mock.calls[0]?.[0]).toMatchObject({ concurrency: 5 });
  });

  it('Accept PR numbers and full conditions and options', async () => {
    await mergeCommand().parseAsync(['123', '--author', 'alice', '--label', 'ready', '--label', 'automation',
      '--base', 'main', '--head', 'takt/*', '--managed-by-takt', '--include-forks', '--include-draft',
      '--workflow', 'merge-review'], { from: 'user' });
    expect(runMerge.mock.calls[0]?.[0]).toMatchObject({ prNumber: 123, workflow: 'merge-review', includeDraft: true, includeForks: true,
      where: { author: 'alice', labels: ['ready', 'automation'], base_branch: 'main', head_branch: 'takt/*',
        managed_by_takt: true } });
    expect(runMerge.mock.calls[0]?.[0].selectionText).toBeUndefined();
  });

  it.each([
    [3, 2], [4, 2], [3, 1],
  ])('Operation%d RECRUIT%d Returns the end code of unmerged to each label', async (processedCount, mergedCount) => {
    runMerge.mockResolvedValue({ processedCount, mergedCount, preparedCount: 0, exitCode: 1 });
    await mergeCommand().parseAsync([], { from: 'user' });
    expect(process.exitCode).toBe(1);
    expect(ui.info).toHaveBeenCalledWith(`Processed: ${processedCount}, merged: ${mergedCount}, prepared: 0`);
  });

  it('Set end code to zero with run exception', async () => {
    runMerge.mockRejectedValue(new Error('merge workflow failed'));
    await mergeCommand().parseAsync(['123'], { from: 'user' });
    expect(process.exitCode).not.toBe(0);
    expect(process.exitCode).toBeDefined();
    expect(ui.error).toHaveBeenCalled();
  });

  it.each(['0', '9007199254740992'])('Unfair PR Numbers%s does not start processing', async (value) => {
    await expect(mergeCommand().parseAsync([value], { from: 'user' })).rejects.toThrow();
    expect(runMerge).not.toHaveBeenCalled();
  });

  it.each(['Other than changing prompts', 'abc', '1.5', '-1'])('Positional arguments other than numbers%s Pass as a sorting text', async (selectionText) => {
    await mergeCommand().parseAsync(['--', selectionText], { from: 'user' });
    expect(runMerge).toHaveBeenCalledOnce();
    expect(runMerge.mock.calls[0]?.[0]).toMatchObject({ selectionText });
    expect(runMerge.mock.calls[0]?.[0].prNumber).toBeUndefined();
    expect(process.exitCode).toBe(0);
  });

  it.each(['', '   '])('Empty sorting text%j does not start processing', async (value) => {
    await expect(mergeCommand().parseAsync([value], { from: 'user' })).rejects.toThrow();
    expect(runMerge).not.toHaveBeenCalled();
  });

  it('Display selection and reason and exception numbers in output usually', async () => {
    runMerge.mockImplementation(async (options) => {
      options.onSelectionResult([
        { number: 10, selected: true, reason: 'Document only Change' },
        { number: 11, selected: false, reason: 'Includes implementation' },
      ]);
      return { processedCount: 1, mergedCount: 1, preparedCount: 0, exitCode: 0 };
    });
    await mergeCommand().parseAsync(['Document only'], { from: 'user' });
    const lines = ui.info.mock.calls.map(([line]) => String(line));
    expect(lines.some((line) => /#?10\b/u.test(line) && line.includes('Document only Change'))).toBe(true);
    expect(lines.some((line) => /#?11\b/u.test(line))).toBe(true);
    expect(ui.info).toHaveBeenCalledWith('Processed: 1, merged: 1, prepared: 0');
    expect(process.exitCode).toBe(0);
  });

  it('Show selected text failure as a non-zero end', async () => {
    runMerge.mockRejectedValue(new Error('AI selection failed'));
    await mergeCommand().parseAsync(['Document only'], { from: 'user' });
    expect(runMerge).toHaveBeenCalledOnce();
    expect(process.exitCode).toBe(1);
    expect(ui.error).toHaveBeenCalledWith(expect.stringContaining('AI selection failed'));
    expect(ui.info).not.toHaveBeenCalledWith(expect.stringContaining('Processed:'));
  });

  it('Do not start processing if two positions are specified', async () => {
    await expect(mergeCommand().parseAsync(['123', 'Document only'], { from: 'user' })).rejects.toThrow();
    expect(runMerge).not.toHaveBeenCalled();
  });

  it('Do not normally pass terminal control characters for selection to output', async () => {
    runMerge.mockImplementation(async (options) => {
      options.onSelectionResult([{ number: 10, selected: true, reason: '\u001b[31m Document Change\u001b[0m' }]);
      return { processedCount: 1, mergedCount: 1, preparedCount: 0, exitCode: 0 };
    });
    await mergeCommand().parseAsync(['Document only'], { from: 'user' });
    const line = ui.info.mock.calls.map(([value]) => String(value)).find((value) => value.includes('#10'));
    expect(line).toContain('Document Change');
    expect(line).not.toContain('\u001b');
  });

  it('Shows the number of text-selecting operations and exits normally', async () => {
    runMerge.mockResolvedValue({ processedCount: 0, mergedCount: 0, preparedCount: 0, exitCode: 0 });
    await mergeCommand().parseAsync(['Document only'], { from: 'user' });
    expect(runMerge).toHaveBeenCalledOnce();
    expect(ui.info).toHaveBeenCalledWith('Processed: 0, merged: 0, prepared: 0');
    expect(process.exitCode).toBe(0);
  });

  it.each(['0', '-1', '1.5', '9007199254740992'])('Unfair concurrency %s Don’t start processing', async (value) => {
    await expect(mergeCommand().parseAsync(['--concurrency', value], { from: 'user' })).rejects.toThrow();
    expect(runMerge).not.toHaveBeenCalled();
  });
});
