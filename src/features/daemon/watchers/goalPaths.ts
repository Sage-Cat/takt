import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { GoalIdSchema } from '../../../infra/goals/schema.js';

/** Restrict goal listing and reads to registered repositories. */
export async function watchGoalDirectory(cwd: string, goalId?: string): Promise<string> {
  const parts = ['.takt', 'goals'];
  if (goalId !== undefined) parts.push(GoalIdSchema.parse(goalId));
  let path = cwd;
  for (const part of parts) {
    path = join(path, part);
    if (!(await lstat(path)).isDirectory()) throw new Error('Goal ancestor is not a regular directory');
  }
  return path;
}
