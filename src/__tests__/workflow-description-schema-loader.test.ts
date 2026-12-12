import { describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';
import { WorkflowStepRawSchema } from '../core/models/workflow-schemas.js';
import { isDynamicParallelSubSteps } from '../core/models/workflow-types.js';
import { normalizeWorkflowConfig } from '../infra/config/loaders/workflowParser.js';

const description = 'Review changes and report issues that need fixes';
const selectionHint = 'Choose if you want to change external input or permission';
const agent = { name: 'review', instruction: 'Review the changes' };
const call = { name: 'delegate', kind: 'workflow_call', call: 'review-suite' };
const poolCandidate = { ...agent, name: 'optional-review', description };

const stepLocations = [
  { label: 'Normal Steps', step: agent },
  { label: 'system Steps', step: { name: 'wait', kind: 'system' } },
  { label: 'workflow_call Steps', step: call },
  {
    label: 'Parallel Agents for Women',
    step: { name: 'reviews', parallel: [agent] },
  },
  {
    label: 'It’s a quiet parallel workflow_call',
    step: { name: 'reviews', parallel: [call] },
  },
  {
    label: 'parallel.fixed Agents',
    step: { name: 'reviews', parallel: { fixed: [agent], pool: [poolCandidate] } },
  },
] as const;

function setParticipantField(
  step: Record<string, unknown>,
  field: string,
  value: unknown,
): Record<string, unknown> {
  if (Array.isArray(step.parallel)) {
    return { ...step, parallel: step.parallel.map((sub) => ({ ...sub, [field]: value })) };
  }
  if (step.parallel !== undefined) {
    const parallel = step.parallel as { fixed: Record<string, unknown>[]; pool: unknown[] };
    return {
      ...step,
      parallel: {
        ...parallel,
        fixed: parallel.fixed.map((sub) => ({ ...sub, [field]: value })),
      },
    };
  }
  return { ...step, [field]: value };
}

describe('Steps Description Scheme', () => {
  it.each(stepLocations)('$label  description omitted', ({ step }) => {
    expect(WorkflowStepRawSchema.safeParse(step).success).toBe(true);
  });

  it.each(stepLocations)('$label  description Accept and hold', ({ step }) => {
    const raw = setParticipantField(step, 'description', description);

    expect(WorkflowStepRawSchema.parse(raw)).toMatchObject(raw);
  });

  it.each(stepLocations)('$label  selection_hint Contact Us', ({ step }) => {
    const raw = setParticipantField(step, 'selection_hint', selectionHint);

    expect(WorkflowStepRawSchema.safeParse(raw).success).toBe(false);
  });

  it('Reject section_hint for parallel parent steps', () => {
    expect(WorkflowStepRawSchema.safeParse({
      name: 'reviews',
      selection_hint: selectionHint,
      parallel: { fixed: [], pool: [poolCandidate] },
    }).success).toBe(false);
  });

  it('Accept Separation Int on only the candidate for the dynamic pool', () => {
    const raw = {
      name: 'reviews',
      parallel: { pool: [{ ...poolCandidate, selection_hint: ` ${selectionHint} ` }] },
    };

    expect(WorkflowStepRawSchema.parse(raw)).toMatchObject({
      parallel: { pool: [{ description, selection_hint: selectionHint }] },
    });
  });

  it.each([undefined, '', '   ', null, 123])(
    'Invalid dynamic pool description(%j)Contact Us',
    (invalidDescription) => {
      expect(WorkflowStepRawSchema.safeParse({
        name: 'reviews',
        parallel: { pool: [{ ...poolCandidate, description: invalidDescription }] },
      }).success).toBe(false);
    },
  );

  it.each(['', '   ', null, 123])('Invalid selection_hint(%j)Contact Us', (invalidHint) => {
    expect(WorkflowStepRawSchema.safeParse({
      name: 'reviews',
      parallel: { pool: [{ ...poolCandidate, selection_hint: invalidHint }] },
    }).success).toBe(false);
  });
});

describe('Step Description and normalization of action_hint', () => {
  it.each(stepLocations)('$label  description Keep', ({ step }) => {
    const workflow = normalizeWorkflowConfig({
      name: 'descriptions',
      steps: [setParticipantField(step, 'description', description)],
    }, '/project');
    const normalized = workflow.steps[0]!;

    if (Array.isArray(normalized.parallel)) {
      expect(normalized.parallel[0]?.description).toBe(description);
    } else if (normalized.parallel !== undefined) {
      expect(normalized.parallel.fixed[0]?.description).toBe(description);
    } else {
      expect(normalized.description).toBe(description);
    }
  });

  it('dynamic pool selection_hint  selectionHint Retain as', () => {
    const workflow = normalizeWorkflowConfig({
      name: 'selection-hints',
      steps: [{
        name: 'reviews',
        parallel: {
          fixed: [{ ...agent, description }],
          pool: [{ ...poolCandidate, selection_hint: selectionHint }],
        },
      }],
    }, '/project');
    const parallel = workflow.steps[0]!.parallel!;

    expect(isDynamicParallelSubSteps(parallel)).toBe(true);
    if (!isDynamicParallelSubSteps(parallel)) throw new Error('Expected dynamic parallel');
    expect(parallel.pool[0]).toMatchObject({ description, selectionHint });
    expect(parallel.pool[0]).not.toHaveProperty('selection_hint');
    expect(parallel.fixed[0]).not.toHaveProperty('selectionHint');
  });

  it('Keep existing YAML selections in descriptions without setaction_hint', () => {
    const raw: unknown = parseYaml(`
name: legacy-selection
steps:
  - name: reviews
    parallel:
      pool:
        - name: optional-review
          description: ${selectionHint}
          instruction: Review the changes
`);
    const workflow = normalizeWorkflowConfig(raw, '/project');
    const parallel = workflow.steps[0]!.parallel!;

    expect(isDynamicParallelSubSteps(parallel)).toBe(true);
    if (!isDynamicParallelSubSteps(parallel)) throw new Error('Expected dynamic parallel');
    expect(parallel.pool[0]?.description).toBe(selectionHint);
    expect(parallel.pool[0]).not.toHaveProperty('selectionHint');
  });
});
