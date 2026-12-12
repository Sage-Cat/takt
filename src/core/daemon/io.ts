import type { ManagedProcess } from '../../shared/utils/spawn.js';

/** A/C/D/E is specified B The lock command process queries are always respected. */
export interface IoOptions {
  signal: AbortSignal;
  timeoutMs: number;
}

/** B is implemented, C/D is used. */
export interface AsyncLock {
  // Multiple acquisitions are proposed by local-extreme →ts. share Git is common directory/ref unit.
  exclusive<T>(path: string, action: () => Promise<T>, options: IoOptions): Promise<T>;
}

/** C/E It’s not just about how we make it. It’s about how we make it B  shell Asynchronously starts without any intervention. */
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

/** B return after the end confirmation,C/E is used to distinguish the reason and output omitted. */
export interface CommandResult {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: Uint8Array;
  stderr: Uint8Array;
  truncated: boolean;
}

/** B is implemented C/E  git·gh·ps Runs it. Explosives and dates after the child ends reject . */
export interface CommandPort {
  run(request: CommandRunRequest, options: IoOptions): Promise<CommandResult>;
}

/** B/C And that’s what I’m going to do E  PID Identify reuse. */
export interface ProcessOwner {
  pid: number;
  startTime: string | null;
}

/** B So let’s look at this E  unknown  dead to distinguish. */
export type ProcessObservation =
  | { kind: 'alive'; owner: ProcessOwner }
  | { kind: 'dead' }
  | { kind: 'unknown'; reason: string };

/** B to create after startup C  owner Save and A  process check the end of the */
export interface LaunchedProcess {
  owner: ProcessOwner;
  process: ManagedProcess;
}

/** B implements it, C runs it, E uses it for a live or dead interview. */
export interface ProcessPort {
  inspect(owner: ProcessOwner, options: IoOptions): Promise<ProcessObservation>;
  launch(request: CommandRequest, options: IoOptions): Promise<LaunchedProcess>;
}
