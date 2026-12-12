import { realpathSync, statSync } from 'node:fs';
import { isAbsolute, parse } from 'node:path';
import { GoalStore } from '../goals/store.js';
import { readWatchTasks } from '../task/taskStateReader.js';
import { isOpenCodeManagerCloneOwned } from './manager-clone-ownership.js';

export async function resolveOpenCodeManagerCloneDirectories(
  repositoryDirectories: readonly string[],
): Promise<string[]> {
  const directories = new Set<string>();
  for (const repository of repositoryDirectories) {
    const goals = new GoalStore(repository);
    for (const task of await readWatchTasks(repository)) {
      if (task.goal_id === undefined || task.worktree_path === undefined
        || !isAbsolute(task.worktree_path) || goals.find(task.goal_id) === undefined) continue;
      try {
        const directory = realpathSync(task.worktree_path);
        if (directory !== parse(directory).root && statSync(directory).isDirectory()
          && await isOpenCodeManagerCloneOwned(repository, task)) directories.add(directory);
      } catch (error) {
        // Removed clones will be removed from their permissions and other I/O errors will be transmitted.
        if (!(error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR'))) throw error;
      }
    }
  }
  return [...directories].sort();
}
