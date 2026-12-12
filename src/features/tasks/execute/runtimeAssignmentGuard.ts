import { getGlobalConfigDir, getProjectConfigDir } from '../../../infra/config/paths.js';
import {
  getInvocationRuntimeAssignmentOverride,
  resolveInvocationRuntimeProviderFileWithOrigins,
  withTaskRuntimeAssignment,
} from '../../../infra/config/runtime-provider/invocation.js';
import { RuntimeAssignmentSelectionError } from '../../../infra/config/runtime-provider/loader.js';

/**
 * Return the selection error message when the task's runtime_assignment is missing from runtime.yaml.
 *
 * The caller determines whether the task belongs to a goal. Invalid references in
 * provider.defaults.assignment and provider.directories have their own error paths.
 * With `--runtime-assignment`, follow invocation precedence and skip the task's assignment.
 */
export function runtimeAssignmentUnavailableReason(
  cwd: string,
  data: { readonly runtime_assignment?: string } | null | undefined,
): string | undefined {
  const assignment = data?.runtime_assignment;
  if (assignment === undefined || getInvocationRuntimeAssignmentOverride() !== undefined) return undefined;
  try {
    withTaskRuntimeAssignment(assignment, () => resolveInvocationRuntimeProviderFileWithOrigins({
      globalConfigDir: getGlobalConfigDir(),
      projectConfigDir: getProjectConfigDir(cwd),
    }));
  } catch (error) {
    if (error instanceof RuntimeAssignmentSelectionError && error.assignmentName === assignment) {
      return error.message;
    }
    return undefined;
  }
  return undefined;
}
