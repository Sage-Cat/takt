import { describe, expect, it } from 'vitest';
import { GlobalConfigSchema, ProjectConfigSchema, WorkflowConfigRawSchema, WorkflowStepRawSchema } from '../core/models/index.js';
import { validateDoctorGraph } from '../infra/config/loaders/workflowDoctorGraph.js';
import type { WorkflowDiagnostic } from '../infra/config/loaders/workflowDoctorTypes.js';
import { normalizeWorkflowConfig } from '../infra/config/loaders/workflowParser.js';
import { validateWorkflowConfig } from '../core/workflow/engine/WorkflowValidator.js';
import { denormalizeMergeConfig } from '../infra/config/configNormalizers.js';

describe('Merge configuration schema', () => {
  it('Remember that we’re going to have to return the current setting to the saved form', () => {
    expect(denormalizeMergeConfig(undefined)).toBeUndefined();
    expect(denormalizeMergeConfig({ method: 'squash', concurrency: 2, autoStart: false, includeDraft: true,
      includeForks: false, threatCheckMaxDiffBytes: 100,
      workflow: 'merge-review', prepareWorkflow: 'custom-prepare', where: { author: 'alice' } })).toEqual({
      method: 'squash', concurrency: 2, auto_start: false, include_draft: true,
      include_forks: false, threat_check_max_diff_bytes: 100,
      workflow: 'merge-review', prepare_workflow: 'custom-prepare', where: { author: 'alice' },
    });
    expect(denormalizeMergeConfig({})).toEqual({});
  });
  it.each([['project', ProjectConfigSchema], ['global', GlobalConfigSchema]] as const)(
    '%s In Settings merge It’s a choice workflow- Accept a method or independent autostart', (_scope, schema) => {
      const merge = {
        workflow: 'merge-review', prepare_workflow: 'custom-prepare', method: 'rebase', concurrency: 3, auto_start: true, include_draft: true,
        where: { author: 'author', labels: ['ready', 'automation'], base_branch: 'main',
          head_branch: 'takt/*', managed_by_takt: true, same_repository: true },
      };
      expect(schema.parse({ merge, caccia: { enabled: false } })).toMatchObject({ merge: {
        workflow: merge.workflow, prepareWorkflow: merge.prepare_workflow, method: merge.method, concurrency: 3, autoStart: true, includeDraft: true, where: merge.where,
      } });
    },
  );

  it.each([ProjectConfigSchema, GlobalConfigSchema])('prepare_workflow Deny empty characters', (schema) => {
    expect(schema.safeParse({ merge: { prepare_workflow: '' } }).success).toBe(false);
  });

  it.each(['squash', 'merge', 'rebase'])('Merge method%s Accept', (method) => {
    expect(ProjectConfigSchema.parse({ merge: { method } })).toMatchObject({ merge: { method } });
  });

  it('Deny non-contracted merge methods', () => {
    expect(ProjectConfigSchema.safeParse({ merge: { method: 'fast-forward' } }).success).toBe(false);
  });

  it.each([0, -1, 1.5, '100'])('Unauthorized difference limit%j Contact Us', (value) => {
    expect(ProjectConfigSchema.safeParse({ merge: { threat_check_max_diff_bytes: value } }).success).toBe(false);
  });

  it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, '2'])('Unfair merge concurrency %j Contact Us', (value) => {
    expect(ProjectConfigSchema.safeParse({ merge: { concurrency: value } }).success).toBe(false);
    expect(GlobalConfigSchema.safeParse({ merge: { concurrency: value } }).success).toBe(false);
  });
});

describe('System step wait transition validation', () => {
  function diagnostics(timeoutTarget: string) {
    const raw = WorkflowConfigRawSchema.parse({ name: 'wait-graph', initial_step: 'wait_external', steps: [
      { name: 'wait_external', mode: 'system',
        system_inputs: [{ type: 'task_context', source: 'current_task', as: 'external' }],
        wait: { until: 'when(context.wait_external.external.exists == true)', on_timeout: timeoutTarget },
        rules: [{ condition: 'when(true)', next: 'COMPLETE' }] },
      { name: 'timeout', mode: 'system', rules: [{ condition: 'when(true)', next: 'ABORT' }] },
    ] });
    const result: WorkflowDiagnostic[] = [];
    validateDoctorGraph(raw, result);
    return result;
  }

  it('We’re not going to be able to do that. We’re not going to do that', () => {
    expect(diagnostics('timeout')).toEqual([]);
  });

  it('We’re going to have to go through all of them together', () => {
    expect(diagnostics('missing')).toEqual(expect.arrayContaining([
      expect.objectContaining({ level: 'error', path: ['steps', 0, 'wait', 'on_timeout'] }),
    ]));
  });
});

describe('System step wait schema', () => {
  const rawStep = {
    name: 'wait_external', mode: 'system',
    system_inputs: [{ type: 'task_context', source: 'current_task', as: 'external' }],
    rules: [{ condition: 'when(true)', next: 'COMPLETE' }],
  };

  it('Keep the condition, interval, limit, timeout transition from the YAMML input', () => {
    const wait = { until: 'when(context.wait_external.external.exists == true)',
      interval_ms: 20, max_retries: 3, on_timeout: 'comment_timeout' };
    expect(WorkflowStepRawSchema.parse({ ...rawStep, wait })).toMatchObject({ wait });
  });

  it.each([
    { interval_ms: -1 }, { interval_ms: 0 }, { interval_ms: 2_147_483_648 },
    { max_retries: -1 }, { max_retries: 1.5 }, { max_retries: Number.MAX_SAFE_INTEGER + 1 },
  ])('Unauthorized wait attributes%j Contact Us', (invalid) => {
    const wait = { until: 'when(true)', interval_ms: 15_000, max_retries: 120, on_timeout: 'ABORT', ...invalid };
    expect(WorkflowStepRawSchema.safeParse({ ...rawStep, wait }).success).toBe(false);
  });

  it('Accept system input of PR state', () => {
    const input = { type: 'pr_status', source: 'current_pr', as: 'status' };
    expect(WorkflowStepRawSchema.parse({ ...rawStep, system_inputs: [input] })).toMatchObject({ system_inputs: [input] });
  });

  it('Keep HEAD and postrun references from raw input to running time settings for CI failure', () => {
    const inputs = [
      { type: 'pr_ci_failure', source: 'current_pr', as: 'failure', head_sha: '{context:wait.status.headSha}' },
      { type: 'pr_status', source: 'current_pr', as: 'status', rerun_from: '{effect:retry.rerun_ci.rerun}' },
    ];
    const config = normalizeWorkflowConfig({ name: 'ci-evidence', initial_step: rawStep.name,
      steps: [{ ...rawStep, system_inputs: inputs }],
    }, process.cwd());
    expect(config.steps[0]?.systemInputs).toEqual(inputs);
    expect(() => validateWorkflowConfig(config, { projectCwd: '/project' })).not.toThrow();
  });

  it('Normalize and maintain the CI re-runfefefefin to refer to the failure information', () => {
    const effect = { type: 'rerun_ci', pr: '{context:identify.pr.number}', failure: '{context:evidence.failure}' };
    const config = normalizeWorkflowConfig({ name: 'ci-retry', initial_step: rawStep.name,
      steps: [{ ...rawStep, effects: [effect] }],
    }, process.cwd());
    expect(config.steps[0]?.effects).toEqual([effect]);
    expect(() => validateWorkflowConfig(config, { projectCwd: '/project' })).not.toThrow();
  });

  it.each([1, 15_000, 2_147_483_647, undefined])('Effective Distance%s Normalize and keep it in runtime validation', (interval_ms) => {
    const workflow = normalizeWorkflowConfig({ name: 'valid-interval', initial_step: rawStep.name,
      steps: [{ ...rawStep, wait: { until: 'when(false)', interval_ms, on_timeout: 'ABORT' } }],
    }, process.cwd());
    const step = workflow.steps[0]!;
    if (step.kind !== 'system') throw new Error('Expected system step');
    expect(step.wait?.intervalMs).toBe(interval_ms ?? 15_000);
    expect(step.wait?.maxRetries).toBe(120);
    expect(() => validateWorkflowConfig(workflow, { projectCwd: '/project' })).not.toThrow();
  });

  it.each([0, -1, 1.5, 2_147_483_648])('Unauthorized intervals even in direct-built settings%s Contact Us', (intervalMs) => {
    const workflow = normalizeWorkflowConfig({ name: 'invalid-interval', initial_step: rawStep.name,
      steps: [{ ...rawStep, wait: { until: 'when(false)', on_timeout: 'ABORT' } }],
    }, process.cwd());
    const step = workflow.steps[0]!;
    if (step.kind !== 'system') throw new Error('Expected system step');
    step.wait!.intervalMs = intervalMs;
    expect(() => validateWorkflowConfig(workflow, { projectCwd: '/project' })).toThrow();
  });

  it('We’re going to have to make sure that we’re not doing this', () => {
    const effect = { type: 'commit_and_push', pr: 123 };
    expect(WorkflowStepRawSchema.parse({ ...rawStep, effects: [effect] })).toMatchObject({ effects: [effect] });
  });

  it('Keep the explicit plain_text specified for the comm_pr to run-time settings', () => {
    const effect = { type: 'comment_pr', pr: 123, body: '[unit](https://example.invalid)', body_format: 'plain_text' };
    const config = normalizeWorkflowConfig({ name: 'plain-comment', initial_step: rawStep.name,
      steps: [{ ...rawStep, effects: [effect] }],
    }, process.cwd());
    expect(config.steps[0]?.effects).toEqual([effect]);
  });

  it('Uncompletion of unspecified output formats, refuse invalid output formats', () => {
    const effect = { type: 'comment_pr', pr: 123, body: 'body_format: plain_text' };
    expect(WorkflowStepRawSchema.parse({ ...rawStep, effects: [effect] }).effects).toEqual([effect]);
    expect(WorkflowStepRawSchema.safeParse({ ...rawStep, effects: [{ ...effect, body_format: 'html' }] }).success).toBe(false);
  });

  it.each([0, 2, Number.MAX_SAFE_INTEGER, undefined])('Valid retry limit%s raw Keeping from input to execution verification', (max_retries) => {
    const workflow = normalizeWorkflowConfig({ name: 'valid-retries', initial_step: rawStep.name,
      steps: [{ ...rawStep, wait: { until: 'when(false)', max_retries, on_timeout: 'ABORT' } }],
    }, process.cwd());
    const step = workflow.steps[0]!;
    if (step.kind !== 'system') throw new Error('Expected system step');
    expect(step.wait?.maxRetries).toBe(max_retries ?? 120);
    expect(() => validateWorkflowConfig(workflow, { projectCwd: '/project' })).not.toThrow();
  });

  it.each([-1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])('Improper retry limit even if directly built%s Contact Us', (maxRetries) => {
    const workflow = normalizeWorkflowConfig({ name: 'invalid-retries', initial_step: rawStep.name,
      steps: [{ ...rawStep, wait: { until: 'when(false)', on_timeout: 'ABORT' } }],
    }, process.cwd());
    const step = workflow.steps[0]!;
    if (step.kind !== 'system') throw new Error('Expected system step');
    step.wait!.maxRetries = maxRetries;
    expect(() => validateWorkflowConfig(workflow, { projectCwd: '/project' })).toThrow();
  });

  it('Deny the wait label for the wait table and the wait label', () => {
    expect(WorkflowStepRawSchema.safeParse({ ...rawStep, wait: { until: 'ready', on_timeout: 'ABORT' } }).success).toBe(false);
    expect(WorkflowStepRawSchema.safeParse({ name: 'agent', instruction: 'Work',
      wait: { until: 'when(true)', on_timeout: 'ABORT' } }).success).toBe(false);
  });

  it('Deny datesout destinations that do not exist when running', () => {
    const workflow = normalizeWorkflowConfig({ name: 'invalid-timeout', initial_step: rawStep.name,
      steps: [{ ...rawStep, wait: { until: 'when(false)', on_timeout: 'missing' } }],
    }, process.cwd());
    expect(() => validateWorkflowConfig(workflow, { projectCwd: '/project' })).toThrow('Unknown wait timeout target');
  });
});
