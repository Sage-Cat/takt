import type { ManagerWorkflowsConfig } from '../../core/models/config-types.js';
import { loadWorkflowByIdentifier } from '../../infra/config/loaders/workflowLoader.js';

export interface ManagerWorkflow {
  name: string;
  description?: string;
  usageDescription?: string;
}

const defaultWorkflows: ManagerWorkflowsConfig = [
  { default: 'Development across responsibilities or user flows that needs multiple review perspectives or adjudication.' },
  { simple: 'Features and fixes with bounded impact that focused tests and one reviewer can cover.' },
];

export function resolveManagerWorkflowSelection(
  cwd: string,
  config: { workflows?: ManagerWorkflowsConfig },
  _language: 'ja' | 'en',
): { workflows?: ManagerWorkflow[]; missingWorkflows: string[] } {
  const configured = config.workflows ?? defaultWorkflows;
  const entries = new Map<string, string | undefined>();
  for (const entry of configured === 'all' ? [] : configured) {
    if (typeof entry === 'string') entries.set(entry, undefined);
    else for (const [name, description] of Object.entries(entry)) entries.set(name, description);
  }
  const workflows: ManagerWorkflow[] = [];
  const missingWorkflows: string[] = [];
  for (const [name, usageDescription] of entries) {
    const workflow = loadWorkflowByIdentifier(name, cwd);
    if (workflow === null) missingWorkflows.push(name);
    else workflows.push({ name, description: workflow.description, ...(usageDescription === undefined ? {} : { usageDescription }) });
  }
  return {
    ...(configured === 'all' ? {} : { workflows }),
    missingWorkflows,
  };
}
