import { spawn } from 'node:child_process';
import { platform } from 'node:os';
import { existsSync } from 'node:fs';
import { createLogger } from './debug.js';

const log = createLogger('sleep');

let caffeinateStarted = false;

/**
 * Prevent macOS from sleeping while TAKT runs.
 * -d prevents display sleep to avoid App Nap freezing the process.
 * -i prevents idle sleep.
 * -s prevents system sleep on AC power, including when the lid is closed.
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
 * Reset caffeinateStarted for tests.
 */
export function resetPreventSleepState(): void {
  caffeinateStarted = false;
}
