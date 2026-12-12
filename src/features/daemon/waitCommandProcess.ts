import { setTimeout as delay } from 'node:timers/promises';
import { spawnManagedProcess, terminatePosixProcessTree, type ManagedProcessExit } from '../../shared/utils/spawn.js';
import { startWindowsWaitCommand } from './windowsWaitCommand.js';

export type WaitCommandStop = 'timed_out' | 'cancelled';
export interface WaitCommandExit extends ManagedProcessExit {
  readonly stopped?: WaitCommandStop;
}
export interface WaitCommandProcess {
  // After a stop failure, keep waiting for the owned process group to exit.
  wait(): Promise<WaitCommandExit>;
  stop(reason: WaitCommandStop): Promise<void>;
}

function isProcessGroupRunning(pid: number): boolean {
  try { process.kill(-pid, 0); return true; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false;
    throw error;
  }
}

export function startWaitCommand(command: string, cwd: string, env: NodeJS.ProcessEnv, collect: (chunk: Buffer) => void): WaitCommandProcess {
  if (process.platform === 'win32') return startWindowsWaitCommand(command, cwd, env, collect);
  const managed = spawnManagedProcess(command, [], {
    cwd, env, shell: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  }, undefined);
  managed.child.stdout!.on('data', collect);
  managed.child.stderr!.on('data', collect);
  let stopped: WaitCommandStop | undefined;
  let termination: Promise<void> | undefined;
  const stop = (reason: WaitCommandStop): Promise<void> => termination ??= (async () => {
    // Treat requests for an already vanished group as natural exit. Record a stop only when it succeeds.
    if (await terminatePosixProcessTree(managed.child.pid)) stopped = reason;
  })().finally(() => { termination = undefined; });
  return {
    async wait() {
      const exit = await managed.wait();
      // close may skip descendants with redirected streams. Retain ownership until the group exits.
      while (true) {
        // Report stop failures to the caller. The wait process still owns the descendants.
        if (termination !== undefined) {
          await termination.catch(() => {});
          continue;
        }
        try {
          if (managed.child.pid === undefined || !isProcessGroupRunning(managed.child.pid)) return { ...exit, stopped };
        } catch (error) {
          // Failed observation does not establish that the group exited. Retain ownership until stop succeeds or exit is confirmed.
          collect(Buffer.from(`\nProcess group monitoring failed: ${String(error)}`));
          await stop('cancelled').catch((stopError: unknown) => {
            collect(Buffer.from(`\nProcess group stop failed: ${String(stopError)}`));
          });
        }
        await delay(50);
      }
    },
    stop,
  };
}
