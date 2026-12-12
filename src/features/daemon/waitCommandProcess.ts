import { setTimeout as delay } from 'node:timers/promises';
import { spawnManagedProcess, terminatePosixProcessTree, type ManagedProcessExit } from '../../shared/utils/spawn.js';
import { startWindowsWaitCommand } from './windowsWaitCommand.js';

export type WaitCommandStop = 'timed_out' | 'cancelled';
export interface WaitCommandExit extends ManagedProcessExit {
  readonly stopped?: WaitCommandStop;
}
export interface WaitCommandProcess {
  // In the failure of the stop process, you will not set it down and wait until the process you own is finished.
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
    // The demand for the missing group ends naturally. Only a successful stop will be reflected in the result.
    if (await terminatePosixProcessTree(managed.child.pid)) stopped = reason;
  })().finally(() => { termination = undefined; });
  return {
    async wait() {
      const exit = await managed.wait();
      // Close is owned until the group is wiped out, since it doesn't wait for the redirected offspring.
      while (true) {
        // The stop fails return to the call to stop, and the wait continues to possess the offspring.
        if (termination !== undefined) {
          await termination.catch(() => {});
          continue;
        }
        try {
          if (managed.child.pid === undefined || !isProcessGroupRunning(managed.child.pid)) return { ...exit, stopped };
        } catch (error) {
          // Unobserved is not evidence of annihilation. We own a group until we can try to stop it or confirm it.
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
