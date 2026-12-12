import { getGlobalConfigDir, getProjectConfigDir } from '../../../infra/config/paths.js';
import {
  getInvocationRuntimeAssignmentOverride,
  resolveInvocationRuntimeProviderFileWithOrigins,
  withTaskRuntimeAssignment,
} from '../../../infra/config/runtime-provider/invocation.js';
import { RuntimeAssignmentSelectionError } from '../../../infra/config/runtime-provider/loader.js';

/**
 * Only if the task itself runtime_assignion has disappeared from runtime. yaml, return the text of the selection error.
 *
 * So, let's go back to the question of whether we're going to make a decision about whether or not we're going to make a decision.
 * Reference fraud is not judged for separate sentences and separate routes.`--runtime-assignment` Task name is solved when starting
 * We don't use it so we don't judge it by its existing priorities.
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
