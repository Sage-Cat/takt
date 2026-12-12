import { describe, expect, it } from 'vitest';
import type { WorkflowCategoryNode, WorkflowWithSource } from '../infra/config/index.js';
import { flattenWorkflowCategories } from '../features/web-ui/workflow-catalog.js';

describe('Web UI workflow catalog', () => {
  it('flattens nested categories while preserving qualified workflow ids', () => {
    const categories: WorkflowCategoryNode[] = [{
      name: 'Development',
      workflows: ['default'],
      children: [{ name: 'Frontend', workflows: ['frontend'], children: [] }],
    }];
    const workflows = new Map<string, WorkflowWithSource>([
      ['default', { config: { name: 'default', description: 'Standard' }, source: 'builtin' }],
      ['frontend', { config: { name: 'frontend' }, source: 'project' }],
    ]);

    expect(flattenWorkflowCategories(categories, workflows, { frontend: 'Screen Development' })).toEqual([
      {
        id: 'Development',
        label: 'Development',
        workflows: [{ id: 'default', description: 'Standard', source: 'builtin' }],
      },
      {
        id: 'Development/Frontend',
        label: 'Development / Frontend',
        workflows: [{ id: 'frontend', description: 'Screen Development', source: 'project' }],
      },
    ]);
  });
});
