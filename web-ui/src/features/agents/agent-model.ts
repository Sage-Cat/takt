import type { Inventory, LogSubject, Worker } from '../../../../src/features/web-ui/director-api.js';
import type { WorkerAvailability } from './use-agent-log.js';
import { DIRECTOR } from '../../shared/director-target.js';

type AgentTask = Worker['tasks'][number];
export type Agent = {
  id: string;
  name: string;
  description: string;
} & ({ kind: 'conversation' } | { kind: 'worker'; tasks: readonly AgentTask[]; lastTask?: Worker['lastTask']; historyIncomplete?: true });

const WORKER_STATUS = {
  ready: 'Idle',
  connected: 'Connected',
  disconnected: 'Disconnected',
} satisfies Record<Worker['status'], string>;

export function workerId(worker: Worker): string { return `worker:${worker.name}`; }

export function workerName(worker: Worker): string { return worker.kind === 'builtin' ? 'Local Worker' : worker.name; }

export function workerDescription(worker: Worker): string {
  return worker.kind === 'builtin' ? workerStatus(worker) : `Remote · ${workerStatus(worker)}`;
}

function workerStatus(worker: Worker): string {
  if (worker.tasks.some(({ status }) => status === 'running')) return 'Working';
  if (worker.tasks.some(({ status }) => status === 'incomplete')) return 'Could not retrieve execution status';
  if (worker.tasks.some(({ status }) => status === 'unobserved')) return 'Unknown status';
  if (worker.tasks.length > 0) return 'Task assigned';
  if (worker.historyIncomplete) return 'Unknown status';
  return worker.status === 'disconnected' ? WORKER_STATUS.disconnected : WORKER_STATUS.ready;
}

export function managerStatus(inventory: Inventory, workers: readonly Worker[], availability: WorkerAvailability, id: string): string {
  if (availability !== 'available') return 'Unknown status';
  const tasks = workers.flatMap((worker) => worker.tasks.filter(({ managerId }) => managerId === id));
  if (tasks.some(({ status }) => status === 'running')) return 'Working';
  if (inventory.incomplete || tasks.some(({ status }) => status !== 'reserved') || workers.some(({ historyIncomplete }) => historyIncomplete)
    || !workers.some(({ status }) => status !== 'disconnected')) return 'Unknown status';
  return tasks.length > 0 ? 'Task assigned' : 'Idle';
}

export function describeAgent(inventory: Inventory, workers: readonly Worker[], availability: WorkerAvailability, id: string): Agent {
  const worker = workers.find((candidate) => workerId(candidate) === id);
  if (worker !== undefined) {
    return { id, kind: 'worker', name: workerName(worker), description: availability === 'available' ? workerDescription(worker) : 'Unknown status', tasks: worker.tasks, lastTask: worker.lastTask, historyIncomplete: worker.historyIncomplete };
  }
  const manager = inventory.managers.find((candidate) => candidate.id === id);
  if (manager !== undefined) {
    const description = ['Manager', managerStatus(inventory, workers, availability, id), ...manager.repositories.map(({ name }) => name)].join(' · ');
    return { id, kind: 'conversation', name: manager.name, description };
  }
  return { id: DIRECTOR, kind: 'conversation', name: 'Director', description: `Director · ${inventory.running ? 'Responding' : 'Idle'}` };
}

export function agentLogSubject(agent: Agent, task: string | null): LogSubject | null {
  if (agent.kind === 'conversation') return { agent: agent.id };
  return task === null ? null : { task };
}
