import type { Language } from '../../core/models/types.js';
import type { WorkflowAssignment } from '../../core/workflow/workflow-prompt-context.js';
import { loadTemplate } from './index.js';

const phaseNames = {
  1: 'Work phase (Phase 1)',
  2: 'Report phase (Phase 2)',
  3: 'Judgment phase (Phase 3)',
};

export function phaseName(phase: 1 | 2 | 3, _language: Language): string {
  return phaseNames[phase];
}

export function assignmentStepName(
  assignment: Pick<WorkflowAssignment, 'stepName' | 'parallelParent' | 'internalStep'>,
  _language: Language,
): string {
  const internal = assignment.internalStep;
  if (internal?.kind === 'team_part') {
    return `${internal.partName} (part of ${internal.ownerStepName})`;
  }
  if (internal?.kind === 'loop_monitor') {
    return `loop monitor judgment for ${internal.ownerStepName}`;
  }
  if (assignment.parallelParent === undefined) return assignment.stepName;
  return `${assignment.stepName} (parallel substep of ${assignment.parallelParent})`;
}

export function renderPhaseContext(
  assignment: Pick<WorkflowAssignment, 'stepName' | 'parallelParent' | 'internalStep' | 'stepIteration'>,
  phase: 1 | 2 | 3,
  language: Language,
  selectRule = true,
): string {
  return loadTemplate(`parts/phase${phase}_context`, language, {
    stepName: assignmentStepName(assignment, language),
    stepIteration: String(assignment.stepIteration),
    selectRule,
  });
}

export function stripPhaseContext(instruction: string, phaseContext: string): string {
  const body = instruction.trimStart();
  const prefix = phaseContext.trimStart();
  return body.startsWith(prefix) ? body.slice(prefix.length).trimStart() : instruction;
}
