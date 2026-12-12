/**
 * Task display utilities
 *
 * Dissociate UI/ View Functions
 */

import chalk from 'chalk';
import { header, info, divider } from '../../shared/ui/index.js';
import type { TaskRunner } from './runner.js';

/**
 * Show Tasks List
 */
export function showTaskList(runner: TaskRunner): void {
  const tasks = runner.listTasks();

  console.log();
  divider('=', 60);
  header('TAKT Task List');
  divider('=', 60);
  console.log(chalk.gray(`Task File: ${runner.getTasksFilePath()}`));
  divider('-', 60);

  if (tasks.length === 0) {
    console.log();
    info('There is no task to wait for execution.');
    console.log(chalk.gray(`\n Task File: ${runner.getTasksFilePath()} Please check.`));
    console.log(chalk.gray('takt add You can add tasks.'));
    return;
  }

  console.log(chalk.green(`\n${tasks.length} There is a task:\n`));

  for (let i = 0; i < tasks.length; i++) {
    const task = tasks[i];
    if (task) {
      const firstLine = task.content.trim().split('\n')[0]?.slice(0, 60) ?? '';
      console.log(chalk.cyan.bold(`  [${i + 1}] ${task.name}`));
      console.log(chalk.gray(`      ${firstLine}...`));

      if (task.data) {
        const extras: string[] = [];
        if (task.data.worktree) {
          extras.push(`worktree: ${typeof task.data.worktree === 'string' ? task.data.worktree : 'auto'}`);
        }
        if (task.data.branch) {
          extras.push(`branch: ${task.data.branch}`);
        }
        if (typeof task.data.workflow === 'string') {
          extras.push(`workflow: ${task.data.workflow}`);
        }
        if (extras.length > 0) {
          console.log(chalk.dim(`      [${extras.join(', ')}]`));
        }
      }
    }
  }

  console.log();
  divider('=', 60);
  console.log(chalk.yellow.bold('How to use:'));
  console.log(chalk.gray('  /add-task           Add tasks'));
  console.log(chalk.gray('  /task run           execute the following tasks:'));
  console.log(chalk.gray('  /task run <name>    Perform a specified task'));
}
