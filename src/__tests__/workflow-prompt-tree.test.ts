import { describe, expect, it, vi } from 'vitest';
import type { WorkflowConfig, WorkflowStep } from '../core/models/types.js';
import { buildWorkflowPromptTree, locateWorkflowPromptStep, renderWorkflowPromptTree } from '../core/workflow/workflow-prompt-context.js';
import { makeStep, makeWorkflowResumePointEntry } from './test-helpers.js';

function workflow(name: string, steps: WorkflowStep[], description?: string): WorkflowConfig {
  return { name, steps, description, maxSteps: 20, initialStep: steps[0]!.name };
}

const expectedTree = `- root (workflow): Overall roles
  - review: Parallel Review
    - direct
    - nested: Call child
      - shared (workflow)
        - dynamic
          - fixed: Always run
          - optional (runs only when selected at runtime): When selected
  - again
    - shared (workflow)
      - dynamic
        - fixed: Always run
        - optional (runs only when selected at runtime): When selected`;

function fixture() {
  const child = workflow('shared', [makeStep({ name: 'dynamic', parallel: {
    kind: 'dynamic', selection: { mode: 'replace' },
    fixed: [{ name: 'fixed', instruction: '', personaDisplayName: 'fixed', description: 'Always run' }],
    pool: [{ name: 'optional', instruction: '', personaDisplayName: 'optional', description: 'When selected' }],
  } })]);
  const root = workflow('root', [
    makeStep({ name: 'review', description: 'Parallel Review', parallel: [
      makeStep({ name: 'direct' }),
      { name: 'nested', kind: 'workflow_call', instruction: '', personaDisplayName: 'call', call: 'shared', description: 'Call child', rules: [] },
    ] }),
    { name: 'again', kind: 'workflow_call', instruction: '', personaDisplayName: 'call', call: 'shared', rules: [] },
  ], 'Overall roles');
  const resolver = vi.fn(() => child);
  return { root, resolver, tree: buildWorkflowPromptTree(root, resolver, '/project', '/work') };
}

describe('workflow prompt definition tree', () => {
  it('renders static and dynamic parallel definitions, descriptions, and each occurrence of a shared workflow', () => {
    const { tree, resolver } = fixture();
    const rendered = renderWorkflowPromptTree(tree, [['steps', 0]], 'en');
    expect(rendered).toBe(expectedTree.replace('review: Parallel Review', 'review: Parallel Review ← current'));
    expect(rendered.match(/← current/g)).toHaveLength(1);
    expect(resolver.mock.calls).toHaveLength(2);
  });

  it('marks the parallel substep rather than its parent', () => {
    const { tree } = fixture();
    const location = locateWorkflowPromptStep(tree, [], ['steps', 0, 'parallel', 0]);
    expect(location.route).toEqual([['steps', 0, 'parallel', 0]]);
    expect(location.parallelParent).toBe('review');
    const rendered = renderWorkflowPromptTree(tree, location.route, 'en');
    expect(rendered).toBe(expectedTree.replace('    - direct', '    - direct ← current'));
    expect(rendered.match(/← current/g)).toHaveLength(1);
  });

  it.each(['fixed', 'optional'] as const)('resolves the call inside a parallel parent and marks its dynamic %s substep', (name) => {
    const { tree } = fixture();
    const prefix = [
      makeWorkflowResumePointEntry({ workflow: 'root', workflow_ref: 'root', step: 'review', kind: 'parallel' }),
      makeWorkflowResumePointEntry({ workflow: 'root', workflow_ref: 'root', step: 'nested', kind: 'workflow_call' }),
    ];
    const location = locateWorkflowPromptStep(tree, prefix, ['steps', 0, 'parallel', name === 'fixed' ? 'fixed' : 'pool', 0]);
    expect(location.route).toEqual([['steps', 0, 'parallel', 1], ['steps', 0, 'parallel', name === 'fixed' ? 'fixed' : 'pool', 0]]);
    const line = name === 'fixed' ? '          - fixed: Always run' : '          - optional (runs only when selected at runtime): When selected';
    const rendered = renderWorkflowPromptTree(tree, location.route, 'en');
    expect(rendered).toBe(expectedTree.replace(line, `${line} ← current`));
    expect(rendered.match(/← current/g)).toHaveLength(1);
  });

  it('marks only the second call site of the same workflow', () => {
    const { tree } = fixture();
    const prefix = [makeWorkflowResumePointEntry({ workflow: 'root', workflow_ref: 'root', step: 'again', kind: 'workflow_call' })];
    const location = locateWorkflowPromptStep(tree, prefix, ['steps', 0, 'parallel', 'fixed', 0]);
    const rendered = renderWorkflowPromptTree(tree, location.route, 'en');
    expect(rendered).toBe(`- root (workflow): Overall roles
  - review: Parallel Review
    - direct
    - nested: Call child
      - shared (workflow)
        - dynamic
          - fixed: Always run
          - optional (runs only when selected at runtime): When selected
  - again
    - shared (workflow)
      - dynamic
        - fixed: Always run ← current
        - optional (runs only when selected at runtime): When selected`);
    expect(rendered.match(/← current/g)).toHaveLength(1);
  });

  it('uses the active parallel scope when a top-level step has the same name', () => {
    const root = workflow('root', [makeStep({ name: 'same' }), makeStep({ name: 'parallel', parallel: [makeStep({ name: 'same' })] })]);
    const tree = buildWorkflowPromptTree(root, undefined, '/project', '/work');
    expect(renderWorkflowPromptTree(tree, locateWorkflowPromptStep(tree, [], ['steps', 1, 'parallel', 0]).route, 'en')).toBe(`- root (workflow)
  - same
  - parallel
    - same ← current`);
  });

  it('distinguishes same-name parallel parents and children by their complete paths', () => {
    const root = workflow('root', [makeStep({ name: 'same', parallel: [makeStep({ name: 'same' })] })]);
    const tree = buildWorkflowPromptTree(root, undefined, '/project', '/work');
    const parent = locateWorkflowPromptStep(tree, [], ['steps', 0]);
    const child = locateWorkflowPromptStep(tree, [], ['steps', 0, 'parallel', 0]);
    expect(parent.parallelParent).toBeUndefined();
    expect(child.parallelParent).toBe('same');
    expect(renderWorkflowPromptTree(tree, parent.route, 'en')).toBe(`- root (workflow)
  - same ← current
    - same`);
    expect(renderWorkflowPromptTree(tree, child.route, 'en')).toBe(`- root (workflow)
  - same
    - same ← current`);
  });

  it('retains definition lines across phase renders without resolving calls again', () => {
    const { root, tree, resolver } = fixture();
    root.description = 'Changed later';
    expect(renderWorkflowPromptTree(tree, [['steps', 0]], 'en')).toBe(expectedTree.replace('review: Parallel Review', 'review: Parallel Review ← current'));
    expect(renderWorkflowPromptTree(tree, [['steps', 1]], 'en')).toBe(expectedTree.replace('  - again', '  - again ← current'));
    expect(resolver.mock.calls).toHaveLength(2);
  });

  it.each(['missing resolver', 'missing target', 'resolver error'] as const)('keeps unresolved calls as leaves without changing execution errors (%s)', (failure) => {
    const root = workflow('root', [{ name: 'delegate', kind: 'workflow_call', instruction: '', personaDisplayName: 'call', call: 'child', rules: [] }]);
    const resolver = failure === 'missing resolver' ? undefined : vi.fn(() => {
      if (failure === 'resolver error') throw new Error('resolution failed');
      return null;
    });
    const tree = buildWorkflowPromptTree(root, resolver, '/project', '/work');
    const location = locateWorkflowPromptStep(tree, [], ['steps', 0]);
    expect(renderWorkflowPromptTree(tree, location.route, 'en')).toBe('- root (workflow)\n  - delegate ← current');
  });

  it('stops expanding an active workflow reference even when the resolver returns fresh objects', () => {
    const call: WorkflowStep = { name: 'delegate', kind: 'workflow_call', instruction: '', personaDisplayName: 'call', call: 'root', rules: [] };
    const resolver = vi.fn(() => workflow('root', [structuredClone(call)]));
    const tree = buildWorkflowPromptTree(workflow('root', [call]), resolver, '/project', '/work');
    expect(renderWorkflowPromptTree(tree, [['steps', 0]], 'en')).toBe('- root (workflow)\n  - delegate ← current');
    expect(resolver).toHaveBeenCalledTimes(1);
  });

  describe('current marker', () => {
    const language = 'en';
    const marker = '← current';
    const workflowLabel = ' (workflow)';
    it.each(['workflow', 'current step', 'other step'] as const)('preserves a marker in the %s description and marks only the current step', (position) => {
      const workflowDescription = position === 'workflow' ? `Workflow mentions ${marker} here` : 'Workflow description';
      const currentDescription = position === 'current step' ? `Current step mentions ${marker} here` : 'Current step description';
      const otherDescription = position === 'other step' ? `Other step mentions ${marker} here` : 'Other step description';
      const root = workflow('root', [
        makeStep({ name: 'other', description: otherDescription }),
        makeStep({ name: 'current', description: currentDescription }),
      ], workflowDescription);
      const tree = buildWorkflowPromptTree(root, undefined, '/project', '/work');
      const location = locateWorkflowPromptStep(tree, [], ['steps', 1]);

      const rendered = renderWorkflowPromptTree(tree, location.route, language);

      expect(rendered.split('\n')).toEqual([
        `- root${workflowLabel}: ${workflowDescription}`,
        `  - other: ${otherDescription}`,
        `  - current: ${currentDescription} ${marker}`,
      ]);
    });

    it('keeps the exact output when descriptions contain no marker', () => {
      const root = workflow('root', [
        makeStep({ name: 'other', description: 'Other step description' }),
        makeStep({ name: 'current', description: 'Current step description' }),
      ], 'Workflow description');
      const tree = buildWorkflowPromptTree(root, undefined, '/project', '/work');

      const rendered = renderWorkflowPromptTree(tree, [['steps', 1]], language);

      expect(rendered).toBe(`- root${workflowLabel}: Workflow description
  - other: Other step description
  - current: Current step description ${marker}`);
    });
  });

  it('fails when the current route identifies multiple rows', () => {
    const tree = buildWorkflowPromptTree(workflow('root', [makeStep({ name: 'current' })]), undefined, '/project', '/work');
    const duplicateRouteTree = { ...tree, rows: [...tree.rows, tree.rows[1]!] };

    expect(() => renderWorkflowPromptTree(duplicateRouteTree, [['steps', 0]], 'en')).toThrow();
  });

  it('fails when the current route does not identify exactly one row', () => {
    expect(() => renderWorkflowPromptTree(fixture().tree, [['steps', 99]], 'en')).toThrow(/exactly one/);
  });
});
