import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import type { TurnBusiness } from '../../features/daemonTurn/processRuntime.js';

/**
 * The provider SDK  `spawnManagedProcess` Children that have not passed through`detached` instead of)
 * The offspring' PIDs will be informed by their progress.
 *
 * - TAKT_TEST_ABORT=ignore (specified): excretion is never over. The child's handle keeps the event loop alive.
 * - TAKT_TEST_TURN_ABORT=honor: Interrupt `interrupted` . . . . but leave the child.
 * - TAKT_TEST_DROUPS_SIXM_LISTENTES=1:
 * - TAKT_TEST_DELYN_CHLIED_SHUTDOWN=1: Finish a while after the direct child receives SIGTERM.
 */
export function createTurnBusiness(): TurnBusiness {
  return {
    execute: async (_input, io) => {
      const sleeper = 'setInterval(() => {}, 1000)';
      const withGrandchild = process.env.TAKT_TEST_TURN_SPAWNS_GRANDCHILD === '1';
      const delayedChildShutdown = process.env.TAKT_TEST_TURN_DELAYED_CHILD_SHUTDOWN === '1';
      const script = withGrandchild
        ? `const child = require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(sleeper)}], { stdio: 'ignore' });
           console.log(child.pid);
           ${sleeper}`
        : delayedChildShutdown
          ? `process.on('SIGTERM', () => setTimeout(() => process.exit(), 100)); console.log('ready'); ${sleeper}`
          : sleeper;
      const descendant = spawn(process.execPath, ['-e', script], {
        stdio: ['ignore', withGrandchild || delayedChildShutdown ? 'pipe' : 'ignore', 'ignore'],
      });
      const pids = [descendant.pid];
      if (descendant.stdout !== null) {
        const lines = createInterface({ input: descendant.stdout });
        try {
          const [pid] = await once(lines, 'line');
          if (withGrandchild) pids.push(Number(pid));
        } finally { lines.close(); }
      }
      if (process.env.TAKT_TEST_TURN_DROPS_SIGTERM_LISTENERS === '1') process.removeAllListeners('SIGTERM');
      await io.progress(`descendants:${pids.join(',')}`);
      if (process.env.TAKT_TEST_TURN_ABORT !== 'honor') return new Promise<never>(() => {});
      await new Promise<void>((resolve) => {
        if (io.signal.aborted) resolve();
        else io.signal.addEventListener('abort', () => { resolve(); }, { once: true });
      });
      return { kind: 'interrupted' };
    },
    close: async () => {},
  };
}
