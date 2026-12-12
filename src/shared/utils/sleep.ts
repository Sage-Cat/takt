import { spawn } from 'node:child_process';
import { platform } from 'node:os';
import { existsSync } from 'node:fs';
import { createLogger } from './debug.js';

const log = createLogger('sleep');

let caffeinateStarted = false;

/**
 * To prevent the macaOS sleep during the tapt run.
 * -d: Avoid process freezing by display sleep
 * I'm not going to be able to see you again.
 * -s: System sleeper prevention. AC power connection only works and still works on lid closing)
 */
export function preventSleep(): void {
  if (caffeinateStarted) {
    return;
  }

  if (platform() !== 'darwin') {
    return;
  }

  const caffeinatePath = '/usr/bin/caffeinate';
  if (!existsSync(caffeinatePath)) {
    log.info('caffeinate not found, sleep prevention disabled');
    return;
  }

  const child = spawn(caffeinatePath, ['-dis', '-w', String(process.pid)], {
    stdio: 'ignore',
    detached: true,
  });

  child.unref();

  caffeinateStarted = true;

  log.debug('Started caffeinate for sleep prevention', { pid: child.pid });
}

/**
 * Test: caffeinateStarted Reset flag
 */
export function resetPreventSleepState(): void {
  caffeinateStarted = false;
}
