/**
 * The integration test for reference v3-r4 resuscitation of the regexp border.
 *
 * If you don't want to do this, you're going to have to return the previous run.
 * So, let's take a look at this.
 * It's going to be resolved to a real file in the new run.
 * Pass the plain missing sentence to the agent and continue running.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { WorkflowConfig } from '../core/models/index.js';

vi.mock('../agents/runner.js', () => ({
  runAgent: vi.fn(),
}));

vi.mock('../core/workflow/evaluation/index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../core/workflow/evaluation/index.js')>();
  const { MockRuleEvaluator } = await import('./rule-evaluator-test-double.js');
  return {
    ...actual,
    RuleEvaluator: MockRuleEvaluator,
  };
});

vi.mock('../core/workflow/phase-runner.js', () => ({
  runReportPhase: vi.fn().mockResolvedValue(undefined),
  runStatusJudgmentPhase: vi.fn().mockResolvedValue({ label: '', method: 'auto_select' }),
}));

vi.mock('../shared/utils/index.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  generateReportDir: vi.fn().mockReturnValue('test-report-dir'),
}));

import { WorkflowEngine } from '../core/workflow/index.js';
import { runAgent } from '../agents/runner.js';
import { inheritResumeReportSnapshot } from '../core/workflow/run/resume-report-snapshot.js';
import { buildRunPaths } from '../core/workflow/run/run-paths.js';
import {
  makeResponse,
  makeStep,
  makeRule,
  mockRunAgentSequence,
  mockRuleEvaluationSequence,
  createTestTmpDir,
  applyDefaultMocks,
} from './engine-test-helpers.js';

const CONSUMER_INSTRUCTION = 'Arbitrate using {report:ai-antipattern-review-1st.md}';

function makeArbitrateConfig(): WorkflowConfig {
  return {
    name: 'resume-arbitrate',
    maxSteps: 10,
    initialStep: 'ai-antipattern-no-fix',
    steps: [
      makeStep('ai-antipattern-no-fix', {
        instruction: CONSUMER_INSTRUCTION,
        rules: [
          makeRule('reviewer right', 'COMPLETE'),
          makeRule('coder right', 'COMPLETE'),
        ],
      }),
    ],
  };
}

describe('resume boundary: {report:X} references across runs', () => {
  const inheritedReportContent = 'REJECT: findings...';
  let tmpDir: string;

  beforeEach(() => {
    vi.resetAllMocks();
    applyDefaultMocks();
    tmpDir = createTestTmpDir();
  });

  afterEach(() => {
    if (existsSync(tmpDir)) {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  function seedAbortedSourceRun(slug: string): void {
    const paths = buildRunPaths(tmpDir, slug);
    mkdirSync(paths.reportsAbs, { recursive: true });
    writeFileSync(join(paths.runRootAbs, 'meta.json'), JSON.stringify({ status: 'aborted' }));
    // The report written earlier by prodcert-attachant-review-1s).
    writeFileSync(join(paths.reportsAbs, 'ai-antipattern-review-1st.md'), inheritedReportContent);
  }

  it('resolves the consumer reference to the inherited snapshot in the new run (v3-r4 shape)', async () => {
    seedAbortedSourceRun('aborted-run');
    await inheritResumeReportSnapshot({ cwd: tmpDir, sourceRunSlug: 'aborted-run', targetRunSlug: 'test-report-dir' });

    mockRunAgentSequence([makeResponse({ persona: 'ai-antipattern-no-fix', content: 'reviewer right' })]);
    mockRuleEvaluationSequence([{ index: 0, method: 'auto_select' }]);

    const engine = new WorkflowEngine(makeArbitrateConfig(), tmpDir, 'resume the arbitration', {
      projectCwd: tmpDir,
      reportDirName: 'test-report-dir',
    });
    const state = await engine.run();

    expect(state.status).toBe('completed');
    expect(vi.mocked(runAgent)).toHaveBeenCalledTimes(1);
    const instruction = vi.mocked(runAgent).mock.calls[0]?.[1] as string;
    const inheritedPath = join(tmpDir, '.takt/runs/test-report-dir/reports/ai-antipattern-review-1st.md');
    expect(instruction).toContain(inheritedReportContent);
    expect(instruction).not.toContain('{report:ai-antipattern-review-1st.md}');
    expect(readFileSync(inheritedPath, 'utf-8')).toBe(inheritedReportContent);
  });

  it('continues with a plain missing-report sentence when the report was not inherited', async () => {
    // No inheritance: No run  reports/ empty createTestTmpDir is created).
    mockRunAgentSequence([makeResponse({ persona: 'ai-antipattern-no-fix', content: 'reviewer right' })]);
    mockRuleEvaluationSequence([{ index: 0, method: 'auto_select' }]);
    const engine = new WorkflowEngine(makeArbitrateConfig(), tmpDir, 'resume the arbitration', {
      projectCwd: tmpDir,
      reportDirName: 'test-report-dir',
    });

    const state = await engine.run();

    expect(state.status).toBe('completed');
    expect(vi.mocked(runAgent)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(runAgent).mock.calls[0]?.[1]).toContain('ai-antipattern-review-1st.md');
  });

  it('continues with the same missing-report sentence when a snapshot lacks the report', async () => {
    // If you inherit from an empty source report, you have to return the value.
    // It doesn't include the subject report.
    const sourcePaths = buildRunPaths(tmpDir, 'aborted-empty');
    mkdirSync(sourcePaths.reportsAbs, { recursive: true });
    writeFileSync(join(sourcePaths.runRootAbs, 'meta.json'), '{}');
    rmSync(buildRunPaths(tmpDir, 'test-report-dir').reportsAbs, { recursive: true, force: true });
    await inheritResumeReportSnapshot({ cwd: tmpDir, sourceRunSlug: 'aborted-empty', targetRunSlug: 'test-report-dir' });
    mockRunAgentSequence([makeResponse({ persona: 'ai-antipattern-no-fix', content: 'reviewer right' })]);
    mockRuleEvaluationSequence([{ index: 0, method: 'auto_select' }]);

    const engine = new WorkflowEngine(makeArbitrateConfig(), tmpDir, 'resume the arbitration', {
      projectCwd: tmpDir,
      reportDirName: 'test-report-dir',
    });

    const state = await engine.run();

    expect(state.status).toBe('completed');
    expect(vi.mocked(runAgent).mock.calls[0]?.[1]).toContain('ai-antipattern-review-1st.md');
  });

});
