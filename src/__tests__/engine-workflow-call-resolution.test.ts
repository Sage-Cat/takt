import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { basename, dirname, join } from 'node:path';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';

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

vi.mock('../core/workflow/phase-runner.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../core/workflow/phase-runner.js')>()),
  runReportPhase: vi.fn(),
  runStatusJudgmentPhase: vi.fn(),
}));

vi.mock('../shared/utils/index.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  generateReportDir: vi.fn().mockReturnValue('test-report-dir'),
}));

import { WorkflowEngine } from '../core/workflow/index.js';
import { runAgent } from '../agents/runner.js';
import {
  invalidateAllResolvedConfigCache,
  invalidateGlobalConfigCache,
  loadWorkflowByIdentifier,
  resolveWorkflowCallTarget,
} from '../infra/config/index.js';
import { getWorkflowTrustInfo } from '../infra/config/loaders/workflowTrustSource.js';
import {
  applyDefaultMocks,
  cleanupWorkflowEngine,
  createTestTmpDir,
  makeRule,
  makeResponse,
  mockRuleEvaluationSequence,
} from './engine-test-helpers.js';
import { findWorkflowCallStep } from './testUtils/workflowCallStepTestHelper.js';
import type {
  WorkflowConfig,
  WorkflowStep,
} from '../core/models/index.js';
import { resetAnalyticsWriter } from '../features/analytics/writer.js';
import { generateReportDir } from '../shared/utils/index.js';
import type { WorkflowExecutionScope } from '../core/workflow/workflow-execution-scope.js';

import {
  createParentWorkflow,
  createWorkflowCallOptions,
  loadWorkflowOrThrow,
  mockPersonaResponses,
  writeWorkflow,
} from './helpers/engine-workflow-call-shared.js';

describe('WorkflowEngine workflow_call resolution and trust', () => {
  let tmpDir: string;
  let cleanupDirs: string[];
  let engine: WorkflowEngine | null = null;
  const originalTaktConfigDir = process.env.TAKT_CONFIG_DIR;

  beforeEach(() => {
    vi.resetAllMocks();
    applyDefaultMocks();
    tmpDir = createTestTmpDir();
    execFileSync('git', ['init', '--quiet'], { cwd: tmpDir });
    execFileSync('git', [
      '-c', 'user.email=test@example.com',
      '-c', 'user.name=Test',
      'commit', '--quiet', '--allow-empty', '-m', 'baseline',
    ], { cwd: tmpDir });
    cleanupDirs = [];
  });

  afterEach(() => {
    vi.useRealTimers();
    if (originalTaktConfigDir === undefined) {
      delete process.env.TAKT_CONFIG_DIR;
    } else {
      process.env.TAKT_CONFIG_DIR = originalTaktConfigDir;
    }
    invalidateGlobalConfigCache();
    invalidateAllResolvedConfigCache();
    resetAnalyticsWriter();
    if (engine) {
      cleanupWorkflowEngine(engine);
      engine = null;
    }
    for (const dir of cleanupDirs) {
      rmSync(dir, { recursive: true, force: true });
    }
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('Reject child workflow, not callable', async () => {
    writeWorkflow(tmpDir, 'child.yaml', `name: child
initial_step: review
max_steps: 5
steps:
  - name: review
    persona: reviewer
    instruction: "Review child workflow"
    rules:
      - condition: done
        next: COMPLETE
`);

    const config = createParentWorkflow(tmpDir, {
      name: 'parent',
      initial_step: 'delegate',
      max_steps: 10,
      steps: [
        {
          name: 'delegate',
          kind: 'workflow_call',
          call: 'child',
          rules: [
            {
              condition: 'COMPLETE',
              next: 'COMPLETE',
            },
            {
              condition: 'ABORT',
              next: 'ABORT',
            },
          ],
        },
      ],
    });

    engine = new WorkflowEngine(config, tmpDir, 'Reject non-callable child', createWorkflowCallOptions(tmpDir));

    const state = await engine.run();

    expect(state.status).toBe('aborted');
    expect(vi.mocked(runAgent)).not.toHaveBeenCalled();
  });

  it('Find workingflow_call sycle and stop', async () => {
    writeWorkflow(tmpDir, 'a.yaml', `name: a
subworkflow:
  callable: true
initial_step: delegate
steps:
  - name: delegate
    kind: workflow_call
    call: b
    rules:
      - condition: COMPLETE
        next: COMPLETE
      - condition: ABORT
        next: ABORT
`);
    writeWorkflow(tmpDir, 'b.yaml', `name: b
subworkflow:
  callable: true
initial_step: delegate
steps:
  - name: delegate
    kind: workflow_call
    call: a
    rules:
      - condition: COMPLETE
        next: COMPLETE
      - condition: ABORT
        next: ABORT
`);

    const rootConfig = createParentWorkflow(tmpDir, {
      name: 'root',
      max_steps: 1,
      initial_step: 'delegate',
      steps: [{
        name: 'delegate',
        kind: 'workflow_call',
        call: 'a',
        rules: [{ condition: 'COMPLETE', next: 'COMPLETE' }],
      }],
    });
    engine = new WorkflowEngine(rootConfig, tmpDir, 'Detect workflow call cycle', createWorkflowCallOptions(tmpDir));

    const state = await engine.run();

    expect(state.status).toBe('aborted');
    expect(vi.mocked(runAgent)).not.toHaveBeenCalled();
  });

  it('Stop after workflow_call depth limit', async () => {
    for (let index = 1; index <= 6; index++) {
      const nextName = `w${index + 1}`;
      writeWorkflow(tmpDir, `w${index}.yaml`, index < 6
        ? `name: w${index}
subworkflow:
  callable: true
initial_step: delegate
steps:
  - name: delegate
    kind: workflow_call
    call: ${nextName}
    rules:
      - condition: COMPLETE
        next: COMPLETE
      - condition: ABORT
        next: ABORT
`
        : `name: w${index}
subworkflow:
  callable: true
initial_step: review
steps:
  - name: review
    persona: reviewer
    instruction: "Deep child"
    rules:
      - condition: done
        next: COMPLETE
`);
    }

    const rootConfig = createParentWorkflow(tmpDir, {
      name: 'root',
      max_steps: 1,
      initial_step: 'delegate',
      steps: [{
        name: 'delegate',
        kind: 'workflow_call',
        call: 'w1',
        rules: [{ condition: 'COMPLETE', next: 'COMPLETE' }],
      }],
    });
    engine = new WorkflowEngine(rootConfig, tmpDir, 'Detect workflow depth limit', createWorkflowCallOptions(tmpDir));

    const state = await engine.run();

    expect(state.status).toBe('aborted');
    expect(vi.mocked(runAgent)).not.toHaveBeenCalled();
  });

  it.each([
    {
      label: 'when rule',
      rule: 'condition: "when(true)"\n        next: COMPLETE',
    },
    {
      label: 'ai() condition',
      rule: 'condition: ai("route to plan")\n        next: COMPLETE',
    },
  ])('loadWorkflowOrThrow  workflow_call Unauthorized $label Before running reject ', ({ rule }) => {
    writeWorkflow(tmpDir, 'invalid-parent.yaml', `name: invalid-parent
initial_step: delegate
max_steps: 5
steps:
  - name: delegate
    kind: workflow_call
    call: child
    rules:
      - ${rule}
`);

    expect(() => loadWorkflowOrThrow('invalid-parent', tmpDir)).toThrow();
    expect(runAgent).not.toHaveBeenCalled();
  });

  it('Otherwise, we’re not going to have to use this function', async () => {
    const externalDir = createTestTmpDir();
    cleanupDirs.push(externalDir);
    const externalWorkflowPath = join(externalDir, 'privileged-child.yaml');
    writeFileSync(externalWorkflowPath, `name: privileged-child
subworkflow:
  callable: true
initial_step: route_context
steps:
  - name: route_context
    kind: system
    effects:
      - type: merge_pr
        pr: 42
    rules:
      - condition: when(true)
        next: COMPLETE
`, 'utf-8');
    writeWorkflow(tmpDir, 'parent.yaml', `name: parent
initial_step: delegate
max_steps: 3
steps:
  - name: delegate
    kind: workflow_call
    call: ${externalWorkflowPath}
    rules:
      - condition: COMPLETE
        next: COMPLETE
      - condition: ABORT
        next: ABORT
`);

    const workflowAborted = vi.fn();
    engine = new WorkflowEngine(
      loadWorkflowOrThrow('parent', tmpDir),
      tmpDir,
      'Block privileged child',
      createWorkflowCallOptions(tmpDir),
    );
    engine.on('workflow:abort', workflowAborted);

    const state = await engine.run();

    expect(state.status).toBe('aborted');
    expect(workflowAborted.mock.calls.map(([, reason]) => reason)).toEqual([
      expect.stringContaining('Workflow step "delegate" cannot call privileged workflow "privileged-child" across trust boundary'),
    ]);
    expect(vi.mocked(runAgent)).not.toHaveBeenCalled();
  });

  it('The return child path will be resolved by the directory criteria for the source workflow', async () => {
    const externalDir = createTestTmpDir();
    cleanupDirs.push(externalDir);
    const externalParentPath = join(externalDir, 'parent.yaml');
    writeFileSync(externalParentPath, `name: external-parent
initial_step: delegate
max_steps: 3
steps:
  - name: delegate
    kind: workflow_call
    call: ./child.yaml
    rules:
      - condition: COMPLETE
        next: COMPLETE
      - condition: ABORT
        next: ABORT
`, 'utf-8');
    writeFileSync(join(externalDir, 'child.yaml'), `name: external-child
subworkflow:
  callable: true
initial_step: review
steps:
  - name: review
    persona: external-reviewer
    instruction: "External child"
    rules:
      - condition: done
        next: COMPLETE
`, 'utf-8');
    writeFileSync(join(tmpDir, 'child.yaml'), `name: project-child
subworkflow:
  callable: true
initial_step: review
steps:
  - name: review
    persona: project-reviewer
    instruction: "Project child"
    rules:
      - condition: done
        next: COMPLETE
`, 'utf-8');

    vi.mocked(runAgent).mockResolvedValueOnce(makeResponse({
      persona: 'external-reviewer',
      content: 'done',
    }));
    mockRuleEvaluationSequence([{ index: 0, method: 'phase3_tag' }]);

    engine = new WorkflowEngine(loadWorkflowOrThrow(externalParentPath, tmpDir), tmpDir, 'Resolve relative child from parent dir', createWorkflowCallOptions(tmpDir));

    const state = await engine.run();
    const calledPersona = vi.mocked(runAgent).mock.calls[0]?.[0];

    expect(state.status).toBeDefined();
    expect(calledPersona).toContain('external-reviewer');
  });

  it('?php $str = $str; $str = $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str; $str;; $str; $str; $str; $str; if ($str; $str; if ($str; $str; $str; if ($str; $str; $str; str; str; str; t; t; t; t; t; t; str; str; $str; str; str; t; t; t; t; t; t; 1; 1; 1; 1; 1;', () => {
    const configDir = createTestTmpDir();
    cleanupDirs.push(configDir);
    process.env.TAKT_CONFIG_DIR = configDir;
    invalidateGlobalConfigCache();
    invalidateAllResolvedConfigCache();

    const externalDir = createTestTmpDir();
    cleanupDirs.push(externalDir);
    const externalParentPath = join(externalDir, 'parent.yaml');
    writeFileSync(externalParentPath, `name: external-parent
initial_step: delegate
max_steps: 3
steps:
  - name: delegate
    kind: workflow_call
    call: takt/coding
    rules:
      - condition: COMPLETE
        next: COMPLETE
      - condition: ABORT
        next: ABORT
`, 'utf-8');
    mkdirSync(dirname(join(externalDir, 'takt', 'coding.yaml')), { recursive: true });
    writeFileSync(join(externalDir, 'takt', 'coding.yaml'), `name: takt/coding
subworkflow:
  callable: true
initial_step: review
steps:
  - name: review
    persona: external-reviewer
    instruction: "External child"
    rules:
      - condition: done
        next: COMPLETE
`, 'utf-8');
    writeWorkflow(tmpDir, 'takt/coding.yaml', `name: takt/coding
subworkflow:
  callable: true
initial_step: review
steps:
  - name: review
    persona: project-reviewer
    instruction: "Project child"
    rules:
      - condition: done
        next: COMPLETE
`);
    const userWorkflowDir = join(configDir, 'workflows', 'takt');
    mkdirSync(userWorkflowDir, { recursive: true });
    writeFileSync(join(userWorkflowDir, 'coding.yaml'), `name: takt/coding
subworkflow:
  callable: true
initial_step: review
steps:
  - name: review
    persona: user-reviewer
    instruction: "User child"
    rules:
      - condition: done
        next: COMPLETE
`, 'utf-8');

    const parentWorkflow = loadWorkflowOrThrow(externalParentPath, tmpDir);
    const childWorkflow = resolveWorkflowCallTarget(
      parentWorkflow,
      findWorkflowCallStep(parentWorkflow, 'delegate'),
      tmpDir,
    );

    expect(childWorkflow?.name).toBe('takt/coding');
    expect(childWorkflow?.steps[0]).toMatchObject({
      kind: 'agent',
      persona: 'project-reviewer',
    });
  });

  it('The named child of the external parser takes priority over user workflow when not in the program', () => {
    const configDir = createTestTmpDir();
    cleanupDirs.push(configDir);
    process.env.TAKT_CONFIG_DIR = configDir;
    invalidateGlobalConfigCache();
    invalidateAllResolvedConfigCache();

    const externalDir = createTestTmpDir();
    cleanupDirs.push(externalDir);
    const externalParentPath = join(externalDir, 'parent.yaml');
    writeFileSync(externalParentPath, `name: external-parent
initial_step: delegate
max_steps: 3
steps:
  - name: delegate
    kind: workflow_call
    call: takt/coding
    rules:
      - condition: COMPLETE
        next: COMPLETE
      - condition: ABORT
        next: ABORT
`, 'utf-8');
    mkdirSync(dirname(join(externalDir, 'takt', 'coding.yaml')), { recursive: true });
    writeFileSync(join(externalDir, 'takt', 'coding.yaml'), `name: takt/coding
subworkflow:
  callable: true
initial_step: review
steps:
  - name: review
    persona: external-reviewer
    instruction: "External child"
    rules:
      - condition: done
        next: COMPLETE
`, 'utf-8');

    const userWorkflowDir = join(configDir, 'workflows', 'takt');
    mkdirSync(userWorkflowDir, { recursive: true });
    writeFileSync(join(userWorkflowDir, 'coding.yaml'), `name: takt/coding
subworkflow:
  callable: true
initial_step: review
steps:
  - name: review
    persona: user-reviewer
    instruction: "User child"
    rules:
      - condition: done
        next: COMPLETE
`, 'utf-8');

    const parentWorkflow = loadWorkflowOrThrow(externalParentPath, tmpDir);
    const childWorkflow = resolveWorkflowCallTarget(
      parentWorkflow,
      findWorkflowCallStep(parentWorkflow, 'delegate'),
      tmpDir,
    );

    expect(childWorkflow?.name).toBe('takt/coding');
    expect(childWorkflow?.steps[0]).toMatchObject({
      kind: 'agent',
      persona: 'user-reviewer',
    });
  });

  it('Named children can fall back to user driveflow', () => {
    const configDir = createTestTmpDir();
    cleanupDirs.push(configDir);
    process.env.TAKT_CONFIG_DIR = configDir;
    invalidateGlobalConfigCache();
    invalidateAllResolvedConfigCache();

    const userWorkflowDir = join(configDir, 'workflows', 'takt');
    mkdirSync(userWorkflowDir, { recursive: true });
    writeFileSync(join(userWorkflowDir, 'coding.yaml'), `name: takt/coding
subworkflow:
  callable: true
initial_step: review
steps:
  - name: review
    persona: user-reviewer
    instruction: "User child"
    rules:
      - condition: done
        next: COMPLETE
`, 'utf-8');
    writeWorkflow(tmpDir, 'parent.yaml', `name: parent
initial_step: delegate
max_steps: 3
steps:
  - name: delegate
    kind: workflow_call
    call: takt/coding
    rules:
      - condition: COMPLETE
        next: COMPLETE
      - condition: ABORT
        next: ABORT
`);

    const parentWorkflow = loadWorkflowOrThrow('parent', tmpDir);

    const childWorkflow = resolveWorkflowCallTarget(
      parentWorkflow,
      findWorkflowCallStep(parentWorkflow, 'delegate'),
      tmpDir,
    );

    expect(childWorkflow?.name).toBe('takt/coding');
    expect(childWorkflow?.steps[0]).toMatchObject({
      kind: 'agent',
      persona: 'user-reviewer',
    });
  });

  it('The named child of the project document rejects the current path_git_ident in / locale', () => {
    const configDir = createTestTmpDir();
    cleanupDirs.push(configDir);
    process.env.TAKT_CONFIG_DIR = configDir;
    invalidateGlobalConfigCache();
    invalidateAllResolvedConfigCache();

    const userWorkflowDir = join(configDir, 'workflows', 'takt');
    mkdirSync(userWorkflowDir, { recursive: true });
    writeFileSync(join(userWorkflowDir, 'coding.yaml'), `name: takt/coding
subworkflow:
  callable: true
initial_step: review
steps:
  - name: review
    persona: user-reviewer
    allow_git_commit: true
    instruction: "User child"
    rules:
      - condition: done
        next: COMPLETE
`, 'utf-8');
    writeWorkflow(tmpDir, 'parent.yaml', `name: parent
initial_step: delegate
max_steps: 3
steps:
  - name: delegate
    kind: workflow_call
    call: takt/coding
    rules:
      - condition: COMPLETE
        next: COMPLETE
      - condition: ABORT
        next: ABORT
`);

    const parentWorkflow = loadWorkflowOrThrow('parent', tmpDir);

    expect(() => resolveWorkflowCallTarget(
      parentWorkflow,
      findWorkflowCallStep(parentWorkflow, 'delegate'),
      tmpDir,
    )).toThrow(
      'Workflow step "delegate" cannot call privileged workflow "takt/coding" across trust boundary',
    );
  });

  it('You can also solve user drivelow fallbacks with no source metadata', () => {
    const configDir = createTestTmpDir();
    cleanupDirs.push(configDir);
    process.env.TAKT_CONFIG_DIR = configDir;
    invalidateGlobalConfigCache();
    invalidateAllResolvedConfigCache();

    const userWorkflowDir = join(configDir, 'workflows', 'takt');
    mkdirSync(userWorkflowDir, { recursive: true });
    writeFileSync(join(userWorkflowDir, 'coding.yaml'), `name: takt/coding
subworkflow:
  callable: true
initial_step: review
steps:
  - name: review
    persona: user-reviewer
    instruction: "User child"
    rules:
      - condition: done
        next: COMPLETE
`, 'utf-8');

    const parentWorkflow = createParentWorkflow(tmpDir, {
      name: 'parent',
      initial_step: 'delegate',
      max_steps: 3,
      steps: [
        {
          name: 'delegate',
          kind: 'workflow_call',
          call: 'takt/coding',
          rules: [
            {
              condition: 'COMPLETE',
              next: 'COMPLETE',
            },
            {
              condition: 'ABORT',
              next: 'ABORT',
            },
          ],
        },
      ],
    });

    const childWorkflow = resolveWorkflowCallTarget(
      parentWorkflow,
      findWorkflowCallStep(parentWorkflow, 'delegate'),
      tmpDir,
    );

    expect(childWorkflow?.name).toBe('takt/coding');
    expect(childWorkflow?.steps[0]).toMatchObject({
      kind: 'agent',
      persona: 'user-reviewer',
    });
  });

  it('The named child of the project parent rejects the built-in deadback with trust blockry', () => {
    writeWorkflow(tmpDir, 'parent.yaml', `name: parent
initial_step: delegate
max_steps: 3
steps:
  - name: delegate
    kind: workflow_call
    call: default
    rules:
      - condition: COMPLETE
        next: COMPLETE
      - condition: ABORT
        next: ABORT
`);

    const parentWorkflow = loadWorkflowOrThrow('parent', tmpDir);

    const childWorkflow = resolveWorkflowCallTarget(
      parentWorkflow,
      findWorkflowCallStep(parentWorkflow, 'delegate'),
      tmpDir,
    );

    expect(childWorkflow?.name).toBe('default');
  });

  it('The procedure parser can call the child’s simple path in the program workflow root', () => {
    writeWorkflow(tmpDir, 'child.yaml', `name: project-child
subworkflow:
  callable: true
initial_step: review
steps:
  - name: review
    persona: project-reviewer
    instruction: "Project child"
    rules:
      - condition: done
        next: COMPLETE
`);
    writeWorkflow(tmpDir, 'parent.yaml', `name: parent
initial_step: delegate
max_steps: 3
steps:
  - name: delegate
    kind: workflow_call
    call: ./child.yaml
    rules:
      - condition: COMPLETE
        next: COMPLETE
      - condition: ABORT
        next: ABORT
`);

    const parentWorkflow = loadWorkflowOrThrow('parent', tmpDir);
    const childWorkflow = resolveWorkflowCallTarget(
      parentWorkflow,
      findWorkflowCallStep(parentWorkflow, 'delegate'),
      tmpDir,
    );

    expect(childWorkflow?.name).toBe('project-child');
    expect(childWorkflow?.steps[0]).toMatchObject({
      kind: 'agent',
      persona: 'project-reviewer',
    });
  });

  it('The procedure parser can resolve abstract child path as it is', () => {
    const externalDir = createTestTmpDir();
    cleanupDirs.push(externalDir);
    const externalWorkflowPath = join(externalDir, 'child.yaml');
    writeFileSync(externalWorkflowPath, `name: external-child
subworkflow:
  callable: true
initial_step: review
steps:
  - name: review
    persona: external-reviewer
    instruction: "External child"
    rules:
      - condition: done
        next: COMPLETE
`, 'utf-8');
    writeWorkflow(tmpDir, 'parent.yaml', `name: parent
initial_step: delegate
max_steps: 3
steps:
  - name: delegate
    kind: workflow_call
    call: ${externalWorkflowPath}
    rules:
      - condition: COMPLETE
        next: COMPLETE
      - condition: ABORT
        next: ABORT
`);

    const parentWorkflow = loadWorkflowOrThrow('parent', tmpDir);

    const childWorkflow = resolveWorkflowCallTarget(
      parentWorkflow,
      findWorkflowCallStep(parentWorkflow, 'delegate'),
      tmpDir,
    );

    expect(childWorkflow?.name).toBe('external-child');
  });

  it('Project document can resolve child child path as it is', async () => {
    const fakeHomeDir = createTestTmpDir();
    cleanupDirs.push(fakeHomeDir);
    const testWorkflowDir = join(fakeHomeDir, '.takt', 'workflows', 'workflow-call-tilde-test');
    const userWorkflowPath = join(testWorkflowDir, 'external.yaml');
    mkdirSync(testWorkflowDir, { recursive: true });
    writeFileSync(userWorkflowPath, `name: tilde-child
subworkflow:
  callable: true
initial_step: review
steps:
  - name: review
    persona: tilde-reviewer
    instruction: "Tilde child"
    rules:
      - condition: done
        next: COMPLETE
`, 'utf-8');
    const parentWorkflow = createParentWorkflow(tmpDir, {
      name: 'parent',
      initial_step: 'delegate',
      max_steps: 3,
      steps: [
        {
          name: 'delegate',
          kind: 'workflow_call',
          call: '~/.takt/workflows/workflow-call-tilde-test/external.yaml',
          rules: [
            {
              condition: 'COMPLETE',
              next: 'COMPLETE',
            },
            {
              condition: 'ABORT',
              next: 'ABORT',
            },
          ],
        },
      ],
    });

    vi.resetModules();
    vi.doMock('node:os', async (importOriginal) => ({
      ...(await importOriginal<typeof import('node:os')>()),
      homedir: () => fakeHomeDir,
    }));

    const { resolveWorkflowCallTarget: resolveWorkflowCallTargetWithMockedHomedir } = await import('../infra/config/loaders/workflowCallResolver.js');

    const childWorkflow = resolveWorkflowCallTargetWithMockedHomedir(
      parentWorkflow,
      findWorkflowCallStep(parentWorkflow, 'delegate'),
      tmpDir,
    );

    expect(childWorkflow?.name).toBe('tilde-child');
    vi.doUnmock('node:os');
    vi.resetModules();
  });

  it('The function expression returns named child identifier, including dot-segment', () => {
    mkdirSync(join(tmpDir, '.takt'), { recursive: true });
    writeFileSync(join(tmpDir, '.takt', 'outside.yaml'), `name: escaped-child
subworkflow:
  callable: true
initial_step: review
steps:
  - name: review
    persona: escaped-reviewer
    instruction: "Escaped child"
    rules:
      - condition: done
        next: COMPLETE
`, 'utf-8');
    writeWorkflow(tmpDir, 'parent.yaml', `name: parent
initial_step: delegate
max_steps: 3
steps:
  - name: delegate
    kind: workflow_call
    call: takt/../../outside
    rules:
      - condition: COMPLETE
        next: COMPLETE
      - condition: ABORT
        next: ABORT
`);

    const parentWorkflow = loadWorkflowOrThrow('parent', tmpDir);

    expect(() => resolveWorkflowCallTarget(
      parentWorkflow,
      findWorkflowCallStep(parentWorkflow, 'delegate'),
      tmpDir,
    )).toThrow(
      'Workflow step "delegate" cannot call invalid workflow identifier "takt/../../outside"',
    );
  });

  it('The procedure parser can resolve @cope ref as it is', () => {
    const configDir = createTestTmpDir();
    cleanupDirs.push(configDir);
    process.env.TAKT_CONFIG_DIR = configDir;
    invalidateGlobalConfigCache();
    invalidateAllResolvedConfigCache();

    const workflowsDir = join(configDir, 'repertoire', '@nrslib', 'takt-ensemble', 'workflows');
    mkdirSync(workflowsDir, { recursive: true });
    writeFileSync(join(workflowsDir, 'expert.yaml'), `name: external-child
subworkflow:
  callable: true
initial_step: review
steps:
  - name: review
    persona: external-reviewer
    instruction: "External child"
    rules:
      - condition: done
        next: COMPLETE
`, 'utf-8');
    writeWorkflow(tmpDir, 'parent.yaml', `name: parent
initial_step: delegate
max_steps: 3
steps:
  - name: delegate
    kind: workflow_call
    call: "@nrslib/takt-ensemble/expert"
    rules:
      - condition: COMPLETE
        next: COMPLETE
      - condition: ABORT
        next: ABORT
`);

    const parentWorkflow = loadWorkflowOrThrow('parent', tmpDir);

    const childWorkflow = resolveWorkflowCallTarget(
      parentWorkflow,
      findWorkflowCallStep(parentWorkflow, 'delegate'),
      tmpDir,
    );

    expect(childWorkflow?.name).toBe('external-child');
  });

  it('The function parser allows user fallback of named child that does not exist in the program', () => {
    const configDir = createTestTmpDir();
    cleanupDirs.push(configDir);
    process.env.TAKT_CONFIG_DIR = configDir;
    invalidateGlobalConfigCache();
    invalidateAllResolvedConfigCache();

    const userWorkflowDir = join(configDir, 'workflows', 'takt');
    mkdirSync(userWorkflowDir, { recursive: true });
    writeFileSync(join(userWorkflowDir, 'coding.yaml'), `name: takt/coding
subworkflow:
  callable: true
initial_step: review
steps:
  - name: review
    persona: external-reviewer
    instruction: "User child"
    rules:
      - condition: done
        next: COMPLETE
`, 'utf-8');
    writeWorkflow(tmpDir, 'parent.yaml', `name: parent
initial_step: delegate
max_steps: 3
steps:
  - name: delegate
    kind: workflow_call
    call: takt/coding
    rules:
      - condition: COMPLETE
        next: COMPLETE
      - condition: ABORT
        next: ABORT
`);

    const parentWorkflow = loadWorkflowOrThrow('parent', tmpDir);

    const childWorkflow = resolveWorkflowCallTarget(
      parentWorkflow,
      findWorkflowCallStep(parentWorkflow, 'delegate'),
      tmpDir,
    );

    expect(childWorkflow?.name).toBe('takt/coding');
    expect(childWorkflow?.steps[0]).toMatchObject({
      kind: 'agent',
      persona: 'external-reviewer',
    });
  });

  it('The current path on the default worktree root resolves worktree workflow as non-progee trust', () => {
    const worktreeRoot = join(tmpDir, '..', 'takt-worktrees', basename(tmpDir));
    const worktreeDir = join(worktreeRoot, 'feature-branch');
    cleanupDirs = [...cleanupDirs, worktreeRoot];
    const worktreeWorkflowPath = join(worktreeDir, '.takt', 'workflows', 'parent.yaml');
    mkdirSync(dirname(worktreeWorkflowPath), { recursive: true });
    writeFileSync(worktreeWorkflowPath, `name: parent
initial_step: delegate
max_steps: 3
steps:
  - name: delegate
    kind: workflow_call
    call: ./takt/coding.yaml
    rules:
      - condition: COMPLETE
        next: COMPLETE
      - condition: ABORT
        next: ABORT
`, 'utf-8');
    mkdirSync(join(worktreeDir, '.takt', 'workflows', 'takt'), { recursive: true });
    writeFileSync(join(worktreeDir, '.takt', 'workflows', 'takt', 'coding.yaml'), `name: takt/coding
subworkflow:
  callable: true
initial_step: review
steps:
  - name: review
    persona: worktree-reviewer
    instruction: "Worktree child"
    rules:
      - condition: done
        next: COMPLETE
`, 'utf-8');

    const parentWorkflow = loadWorkflowByIdentifier('./.takt/workflows/parent.yaml', tmpDir, { lookupCwd: worktreeDir });
    expect(parentWorkflow).not.toBeNull();
    expect(getWorkflowTrustInfo(parentWorkflow!, tmpDir)).toMatchObject({
      source: 'worktree',
      isProjectTrustRoot: false,
      isProjectWorkflowRoot: false,
    });

    const childWorkflow = resolveWorkflowCallTarget(
      parentWorkflow!,
      findWorkflowCallStep(parentWorkflow!, 'delegate'),
      tmpDir,
      worktreeDir,
    );

    expect(childWorkflow?.name).toBe('takt/coding');
    expect(childWorkflow?.steps[0]).toMatchObject({
      kind: 'agent',
      persona: 'worktree-reviewer',
    });
    expect(getWorkflowTrustInfo(childWorkflow!, tmpDir)).toMatchObject({
      source: 'worktree',
      isProjectTrustRoot: false,
      isProjectWorkflowRoot: false,
    });
  });

  it('The current path on the default workingtree root allows user failback child', () => {
    const configDir = createTestTmpDir();
    cleanupDirs.push(configDir);
    process.env.TAKT_CONFIG_DIR = configDir;
    invalidateGlobalConfigCache();
    invalidateAllResolvedConfigCache();

    const userWorkflowDir = join(configDir, 'workflows', 'takt');
    mkdirSync(userWorkflowDir, { recursive: true });
    writeFileSync(join(userWorkflowDir, 'coding.yaml'), `name: takt/coding
subworkflow:
  callable: true
initial_step: review
steps:
  - name: review
    persona: user-reviewer
    instruction: "User child"
    rules:
      - condition: done
        next: COMPLETE
`, 'utf-8');

    const worktreeRoot = join(tmpDir, '..', 'takt-worktrees', basename(tmpDir));
    const worktreeDir = join(worktreeRoot, 'feature-branch');
    cleanupDirs = [...cleanupDirs, worktreeRoot];
    const worktreeWorkflowPath = join(worktreeDir, '.takt', 'workflows', 'parent.yaml');
    mkdirSync(dirname(worktreeWorkflowPath), { recursive: true });
    writeFileSync(worktreeWorkflowPath, `name: parent
initial_step: delegate
max_steps: 3
steps:
  - name: delegate
    kind: workflow_call
    call: takt/coding
    rules:
      - condition: COMPLETE
        next: COMPLETE
      - condition: ABORT
        next: ABORT
`, 'utf-8');

    const parentWorkflow = loadWorkflowByIdentifier('./.takt/workflows/parent.yaml', tmpDir, { lookupCwd: worktreeDir });
    expect(parentWorkflow).not.toBeNull();

    const childWorkflow = resolveWorkflowCallTarget(
      parentWorkflow!,
      findWorkflowCallStep(parentWorkflow!, 'delegate'),
      tmpDir,
      worktreeDir,
    );

    expect(childWorkflow?.name).toBe('takt/coding');
    expect(childWorkflow?.steps[0]).toMatchObject({
      kind: 'agent',
      persona: 'user-reviewer',
    });
  });

  it('The procedure parser rejects unprincipled external child path', () => {
    const externalDir = createTestTmpDir();
    cleanupDirs.push(externalDir);
    const externalWorkflowPath = join(externalDir, 'child.yaml');
    writeFileSync(externalWorkflowPath, `name: external-child
subworkflow:
  callable: true
initial_step: route_context
steps:
  - name: route_context
    kind: system
    effects:
      - type: merge_pr
        pr: 42
    rules:
      - condition: when(true)
        next: COMPLETE
`, 'utf-8');
    writeWorkflow(tmpDir, 'parent.yaml', `name: parent
initial_step: delegate
max_steps: 3
steps:
  - name: delegate
    kind: workflow_call
    call: ${externalWorkflowPath}
    rules:
      - condition: COMPLETE
        next: COMPLETE
      - condition: ABORT
        next: ABORT
`);

    const parentWorkflow = loadWorkflowOrThrow('parent', tmpDir);

    expect(() => resolveWorkflowCallTarget(
      parentWorkflow,
      findWorkflowCallStep(parentWorkflow, 'delegate'),
      tmpDir,
    )).toThrow(
      'Workflow step "delegate" cannot call privileged workflow "external-child" across trust boundary',
    );
  });

  it('The function parser rejects an internal child path with a current_git_comit', () => {
    const externalDir = createTestTmpDir();
    cleanupDirs.push(externalDir);
    const externalWorkflowPath = join(externalDir, 'child.yaml');
    writeFileSync(externalWorkflowPath, `name: external-child
subworkflow:
  callable: true
initial_step: review
steps:
  - name: review
    persona: external-reviewer
    allow_git_commit: true
    instruction: "External child"
    rules:
      - condition: done
        next: COMPLETE
`, 'utf-8');
    writeWorkflow(tmpDir, 'parent.yaml', `name: parent
initial_step: delegate
max_steps: 3
steps:
  - name: delegate
    kind: workflow_call
    call: ${externalWorkflowPath}
    rules:
      - condition: COMPLETE
        next: COMPLETE
      - condition: ABORT
        next: ABORT
`);

    const parentWorkflow = loadWorkflowOrThrow('parent', tmpDir);

    expect(() => resolveWorkflowCallTarget(
      parentWorkflow,
      findWorkflowCallStep(parentWorkflow, 'delegate'),
      tmpDir,
    )).toThrow(
      'Workflow step "delegate" cannot call privileged workflow "external-child" across trust boundary',
    );
  });

  it('You can also solve the path if you want to call the procedure child path from non-probation parser', () => {
    const externalDir = createTestTmpDir();
    cleanupDirs.push(externalDir);
    const externalParentPath = join(externalDir, 'parent.yaml');
    writeFileSync(externalParentPath, `name: external-parent
initial_step: delegate
max_steps: 3
steps:
  - name: delegate
    kind: workflow_call
    call: takt/coding
    rules:
      - condition: COMPLETE
        next: COMPLETE
      - condition: ABORT
        next: ABORT
`, 'utf-8');
    writeWorkflow(tmpDir, 'takt/coding.yaml', `name: takt/coding
subworkflow:
  callable: true
initial_step: review
steps:
  - name: review
    persona: project-reviewer
    instruction: "Project child"
    rules:
      - condition: done
        next: COMPLETE
`);
    const parentWorkflow = loadWorkflowOrThrow(externalParentPath, tmpDir);
    const childWorkflow = resolveWorkflowCallTarget(
      parentWorkflow,
      findWorkflowCallStep(parentWorkflow, 'delegate'),
      tmpDir,
    );

    expect(childWorkflow?.name).toBe('takt/coding');
    expect(childWorkflow?.steps[0]).toMatchObject({
      kind: 'agent',
      persona: 'project-reviewer',
    });
  });

  it('non-project parent from privileged Hey project child  named lookup Reject if you call', () => {
    const externalDir = createTestTmpDir();
    cleanupDirs.push(externalDir);
    const externalParentPath = join(externalDir, 'parent.yaml');
    writeFileSync(externalParentPath, `name: external-parent
initial_step: delegate
max_steps: 3
steps:
  - name: delegate
    kind: workflow_call
    call: takt/coding
    rules:
      - condition: COMPLETE
        next: COMPLETE
      - condition: ABORT
        next: ABORT
`, 'utf-8');
    writeWorkflow(tmpDir, 'takt/coding.yaml', `name: takt/coding
subworkflow:
  callable: true
initial_step: route_context
steps:
  - name: route_context
    kind: system
    effects:
      - type: merge_pr
        pr: 42
    rules:
      - condition: when(true)
        next: COMPLETE
`);

    const parentWorkflow = loadWorkflowOrThrow(externalParentPath, tmpDir);

    expect(() => resolveWorkflowCallTarget(
      parentWorkflow,
      findWorkflowCallStep(parentWorkflow, 'delegate'),
      tmpDir,
    )).toThrow(
      'Workflow step "delegate" cannot call privileged workflow "takt/coding" across trust boundary',
    );
  });
});
