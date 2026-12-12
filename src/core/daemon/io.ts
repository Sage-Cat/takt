import type { ManagedProcess } from '../../shared/utils/spawn.js';

/** A/C/D/E specify these options. B honors them for lock, command, and process queries. */
export interface IoOptions {
  signal: AbortSignal;
  timeoutMs: number;
}

/** B implements this for C/D. The lock stays held until the promise settles. A release failure also rejects it. */
export interface AsyncLock {
  // Acquire locks in this order: project goal execution, goal, then tasks. Scope shared Git locks to the common directory and ref.
  exclusive<T>(path: string, action: () => Promise<T>, options: IoOptions): Promise<T>;
}

/** C/E prepare the command. B starts it asynchronously without a shell. */
export interface CommandRequest {
  executable: string;
  args: readonly string[];
  cwd: string;
  env: Readonly<NodeJS.ProcessEnv>;
  maxOutputBytes: number;
}

export interface CommandRunRequest extends CommandRequest {
  input?: string;
}

/** B returns after confirming exit. C/E distinguish the exit reason from output truncation. */
export interface CommandResult {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: Uint8Array;
  stderr: Uint8Array;
  truncated: boolean;
}

/** B implements this for C/E to run git, gh, and ps. Cancellation or timeout rejects after the child exits. */
export interface CommandPort {
  run(request: CommandRunRequest, options: IoOptions): Promise<CommandResult>;
}

/** B/C persist the process identity. E uses it to detect PID reuse. */
export interface ProcessOwner {
  pid: number;
  startTime: string | null;
}

/** B observes the process state. E distinguishes unknown from dead. */
export type ProcessObservation =
  | { kind: 'alive'; owner: ProcessOwner }
  | { kind: 'dead' }
  | { kind: 'unknown'; reason: string };

/** B creates this after launch. C persists the owner, and A checks that the process exits. */
export interface LaunchedProcess {
  owner: ProcessOwner;
  process: ManagedProcess;
}

/** B implements this for C to launch runs and E to check liveness. The launch deadline covers startup. The signal covers the child's lifetime. */
export interface ProcessPort {
  inspect(owner: ProcessOwner, options: IoOptions): Promise<ProcessObservation>;
  launch(request: CommandRequest, options: IoOptions): Promise<LaunchedProcess>;
}
