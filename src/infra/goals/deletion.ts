import { readWorkspaceRegistry } from '../config/global/workspaceRegistry.js';
import { withWorkspaceEpicLock } from '../epics/lock.js';
import type { EpicMember } from '../epics/schema.js';
import { assertGoalHasNoEpicReferences } from '../epics/service.js';
import { TaskRunner } from '../task/runner.js';
import { isGoalFinished } from './activity.js';
import { deleteGoalEvents } from './events.js';
import { GoalStore } from './store.js';
import type { Goal } from './schema.js';

interface GoalDeletionOptions {
  signal: AbortSignal;
  validateGoal?: (goal: Goal) => void;
  withAssignmentLock(action: () => Promise<void>): Promise<void>;
}

/**
 * Branches, run directories and clones of failed tasks are kept; only the goal, its task records and its saved manager events are removed.
 * `managerWorkspaceId` is the workspace of the manager that deletes the goal; a repository manager has none.
 */
export async function deleteFinishedGoal(
  cwd: string,
  goalId: string,
  globalConfigDirectory: string,
  managerWorkspaceId: string | undefined,
  options?: GoalDeletionOptions,
): Promise<void> {
  const goal: EpicMember = { repositoryDirectory: cwd, goalId };
  const remove = async (): Promise<void> => {
    await assertNoWorkspaceEpicReferences(globalConfigDirectory, goal);
    await deleteGoalRecords(cwd, goalId, options);
  };
  const removeFromAssignment = options === undefined ? remove : () => options.withAssignmentLock(remove);
  if (managerWorkspaceId === undefined) {
    await removeFromAssignment();
    return;
  }
  // Lock Epic first, just like removing the repository from workspace.
  // Epic reference will check all workspace after taking the lock.
  await withWorkspaceEpicLock(globalConfigDirectory, managerWorkspaceId, removeFromAssignment);
}

// The goal of the repository that has been removed from the workspace is continued to be seen by the finished and stopped version of the original workspace.
async function assertNoWorkspaceEpicReferences(globalConfigDirectory: string, goal: EpicMember): Promise<void> {
  for (const workspace of await readWorkspaceRegistry(globalConfigDirectory)) {
    await assertGoalHasNoEpicReferences({ globalConfigDirectory, workspaceId: workspace.id }, goal);
  }
}

async function deleteGoalRecords(cwd: string, goalId: string, options: GoalDeletionOptions | undefined): Promise<void> {
  await new GoalStore(cwd).delete(goalId, (goal) => {
    options?.signal.throwIfAborted();
    if (!isGoalFinished(goal)) throw new Error('Only a completed or aborted goal can be deleted');
    options?.validateGoal?.(goal);
    new TaskRunner(cwd).deleteFinishedGoalTasks(goalId);
    // Explosive the goal directory ahead of it, allowing the goal to be left over and the delete to start over even if it fails on the way.
    deleteGoalEvents(cwd, goalId);
  });
}
