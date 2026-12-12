import { useRef, type ReactNode, type RefObject } from 'react';
import type { Inventory, Worker, WorkerLastTask } from '../../../../src/features/web-ui/director-api.js';
import { DIRECTOR } from '../../shared/director-target.js';
import { useFocusItem, useListFocus } from '../../shared/list-focus.js';
import { MarkdownView } from '../../shared/markdown-view.js';
import { managerStatus, workerDescription, workerId, workerName, type Agent } from './agent-model.js';
import type { DisplayLog, WorkerAvailability } from './use-agent-log.js';

const LOG_STATUS = {
  available: '',
  unavailable: 'Could not retrieve the execution log.',
  incomplete: 'The execution log could not be loaded completely.',
  empty: 'No execution logs yet.',
  loading: 'Loading execution log',
  unassigned: 'No tasks are running.',
} satisfies Record<DisplayLog['status'], string>;
const TIME = new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const TASK_STATUS = {
  running: 'Running',
  reserved: 'Assigned',
  incomplete: 'Unavailable',
  unobserved: 'Unconfirmed',
} satisfies Record<Worker['tasks'][number]['status'], string>;
const COMPLETED_TIME = new Intl.DateTimeFormat('en-US', { dateStyle: 'short', timeStyle: 'medium' });
const FINISHED_STATUS = { completed: 'Completed', failed: 'Failed', exceeded: 'Execution limit reached', pr_failed: 'PR creation failed' } satisfies Record<WorkerLastTask['status'], string>;
const PHASE_LABELS = new Map([[1, 'Execution'], [2, 'Report'], [3, 'Evaluation']]);
const WORKER_EVENT_LABELS = new Map([
  ['workflow_start', 'Workflow started'],
  ['workflow_complete', 'Workflow completed'],
  ['workflow_abort', 'Workflow aborted'],
  ['workflow_call_start', 'Child workflow started'],
  ['workflow_call_complete', 'Child workflow finished'],
  ['step_start', 'Step started'],
  ['step_complete', 'Step finished'],
  ['phase_start', 'Phase started'],
  ['phase_complete', 'Phase finished'],
]);

export function Agents({ inventory, workers, agent, task, log, workerAvailability, logError, headingRef, onSelect, onChat, onRefresh }: {
  inventory: Inventory;
  workers: readonly Worker[];
  agent: Agent;
  task: string | null;
  log: DisplayLog;
  workerAvailability: WorkerAvailability;
  logError: string | undefined;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onSelect: (id: string, task: string | null) => void;
  onChat: (id: string) => void;
  onRefresh: () => void;
}) {
  const taskSwitches = useRef<HTMLDivElement>(null);
  const inspectorHeading = useRef<HTMLHeadingElement>(null);
  const onFocusedTaskRemoval = useListFocus(taskSwitches, inspectorHeading);
  const selectedTask = agent.kind === 'worker' ? agent.tasks.find(({ id }) => id === task) : undefined;
  const recent = agent.kind === 'worker' && workerAvailability === 'available' ? agent.lastTask : undefined;
  const selectedRecent = recent !== undefined && recent.id === task;
  const showWorkerOverview = agent.kind === 'worker' && workerAvailability === 'available' && selectedTask === undefined;
  const showWorkerLog = selectedRecent || selectedTask !== undefined && workerAvailability === 'available';
  const onFocusedRecentRemoval = useFocusItem(recent?.id ?? '', onFocusedTaskRemoval);
  return (
    <section id="agents" aria-labelledby="agents-title">
      <header className="heading"><h1 id="agents-title" tabIndex={-1} ref={headingRef}>Agents</h1></header>
      <div className="agent-layout">
        <div>
          <AgentTree inventory={inventory} workers={workers} availability={workerAvailability} selected={task ?? agent.id} onSelect={onSelect} headingRef={headingRef} />
          {(workerAvailability === 'unavailable' || workerAvailability === 'unsupported') && <div className="worker-feedback actions">
            <p className="small" role="status">{workerAvailability === 'unsupported'
              ? 'The connected daemon does not report worker status.' : 'Could not retrieve worker status.'}</p>
            {workerAvailability === 'unavailable' && <button type="button" aria-label="Retry loading worker status" onClick={onRefresh}>Retry</button>}
          </div>}
        </div>
        <section className="agent-inspector" aria-labelledby="agent-name">
          <div className="actions">
            <h2 id="agent-name" tabIndex={-1} ref={inspectorHeading}>{agent.name}</h2>
            {agent.kind === 'conversation' && <button type="button" onClick={() => onChat(agent.id)}>Open conversation</button>}
          </div>
          <p className="small" id="agent-meta">{agent.description}</p>
          {agent.kind === 'worker' && workerAvailability === 'available' && selectedTask !== undefined && (
            <section id="agent-tasks" aria-label="Current task">
              <h3>{selectedTask.name}</h3>
              <dl>
                <dt>Repository</dt><dd>{selectedTask.repository}</dd>
                <dt>Status</dt><dd>{TASK_STATUS[selectedTask.status]}</dd>
                {log.run !== undefined && <><dt>Workflow</dt><dd>{log.run.workflow}</dd></>}
                {log.run?.currentStep !== undefined && <><dt>Step</dt><dd>{log.run.currentStep}</dd></>}
                {log.run?.phase !== undefined && <><dt>Phase</dt><dd>{PHASE_LABELS.get(log.run.phase) ?? log.run.phase}</dd></>}
              </dl>
            </section>
          )}
          {showWorkerOverview && <>
            {agent.tasks.length === 0 && <p className="small">{agent.historyIncomplete
              ? 'Could not confirm task status.' : 'No tasks are running.'}</p>}
            {recent !== undefined && <section aria-label="Last finished task">
              <h3>Last finished task</h3>
              <div ref={taskSwitches}>
                <button type="button" ref={onFocusedRecentRemoval} data-focus-key={recent.id} aria-pressed={selectedRecent}
                  onClick={() => onSelect(agent.id, recent.id)}>{recent.name}</button>
              </div>
              <p className="small">{recent.repository} · {FINISHED_STATUS[recent.status]} · <time dateTime={recent.completedAt}>
                {COMPLETED_TIME.format(new Date(recent.completedAt))}
              </time></p>
            </section>}
          </>}
          {showWorkerLog && <h3>Execution log</h3>}
          {(agent.kind === 'conversation' || showWorkerLog) && <ActivityLog log={log} richText={agent.kind === 'conversation'} error={logError} onRetry={onRefresh} />}
        </section>
      </div>
    </section>
  );
}

function AgentTree({ inventory, workers, availability, selected, onSelect, headingRef }: {
  inventory: Inventory;
  workers: readonly Worker[];
  availability: WorkerAvailability;
  selected: string;
  onSelect: (id: string, task: string | null) => void;
  headingRef: RefObject<HTMLHeadingElement | null>;
}) {
  const tree = useRef<HTMLDivElement>(null);
  const onFocusedRemoval = useListFocus(tree, headingRef);
  const managerIds = new Set(inventory.managers.map(({ id }) => id));
  const unassignedTasks = (worker: Worker) => worker.tasks.filter(({ managerId }) => managerId === undefined || !managerIds.has(managerId));
  const unassigned = workers.filter((worker) => worker.tasks.length === 0 || unassignedTasks(worker).length > 0);
  const observed = unassigned.filter((worker) => availability === 'available' && !worker.historyIncomplete && worker.tasks.length === 0);
  const idle = observed.filter(({ status }) => status !== 'disconnected');
  const offline = observed.filter(({ status }) => status === 'disconnected');
  const unknown = unassigned.filter((worker) => !observed.includes(worker));
  const selectAgent = (id: string) => onSelect(id, null);
  const workerNode = (worker: Worker, tasks: readonly Worker['tasks'][number][], branch: string) => {
    const id = workerId(worker);
    return <AgentNode key={id} id={id} focusKey={`${branch}:${id}`} name={workerName(worker)}
      status={availability === 'available' ? workerDescription(worker) : 'Unknown status'} selected={selected}
      onSelect={selectAgent} onFocusedRemoval={onFocusedRemoval}>
      {availability === 'available' && tasks.length > 0 && <ul>{tasks.map((task) => (
        <AgentNode key={task.id} id={task.id} name={task.name} status={`${task.repository} · ${TASK_STATUS[task.status]}`}
          selected={selected} onSelect={() => onSelect(id, task.id)} onFocusedRemoval={onFocusedRemoval} />
      ))}</ul>}
    </AgentNode>;
  };

  return (
    <div id="agent-tree" className="agent-tree" aria-label="Agent relationships" ref={tree}>
      <ul>
        <AgentNode id={DIRECTOR} name="Director" status={inventory.running ? 'Responding' : 'Idle'} selected={selected}
          onSelect={selectAgent} onFocusedRemoval={onFocusedRemoval}>
          {inventory.managers.length > 0 && <ul>{inventory.managers.map(({ id, name }) => {
            const assigned = workers.filter(({ tasks }) => tasks.some(({ managerId }) => managerId === id));
            const status = managerStatus(inventory, workers, availability, id);
            return <AgentNode key={id} id={id} name={name} status={status} selected={selected} onSelect={selectAgent}
              onFocusedRemoval={onFocusedRemoval}>
              {assigned.length > 0 && <ul>{assigned.map((worker) => workerNode(worker, worker.tasks.filter(({ managerId }) => managerId === id), id))}</ul>}
            </AgentNode>;
          })}</ul>}
        </AgentNode>
      </ul>
      {idle.length > 0 && <section className="agent-free"><h3>Idle workers</h3><ul>{idle.map((worker) => workerNode(worker, [], 'idle'))}</ul></section>}
      {offline.length > 0 && <section className="agent-free"><h3>Disconnected workers</h3><ul>{offline.map((worker) => workerNode(worker, [], 'offline'))}</ul></section>}
      {unknown.length > 0 && <section className="agent-free"><h3>Workers with unconfirmed assignments</h3><ul>{unknown.map((worker) => workerNode(worker, unassignedTasks(worker), 'unknown'))}</ul></section>}
    </div>
  );
}

function AgentNode({ id, focusKey = id, name, status, selected, onSelect, onFocusedRemoval, children }: {
  id: string;
  focusKey?: string;
  name: string;
  status: string;
  selected: string;
  onSelect: (id: string) => void;
  onFocusedRemoval: (key: string) => void;
  children?: ReactNode;
}) {
  const ref = useFocusItem(focusKey, onFocusedRemoval);
  return (
    <li>
      <button ref={ref} type="button" className="agent-node" data-focus-key={focusKey} aria-pressed={id === selected} onClick={() => onSelect(id)}>
        <strong>{name}</strong><span className="small agent-state">{status}</span>
      </button>
      {children}
    </li>
  );
}

function ActivityLog({ log, richText, error, onRetry }: {
  log: DisplayLog;
  richText: boolean;
  error: string | undefined;
  onRetry: () => void;
}) {
  const statusMessage = !richText && log.status === 'available' && !log.events?.some(({ message }) => message.trim() !== '')
    ? 'No output recorded yet.' : LOG_STATUS[log.status];
  return (
    <>
      <ol id="agent-log" className="agent-log" aria-label="Execution log" tabIndex={0} hidden={!log.events?.length}>
        {log.events?.map(({ timestamp, step, type, phase, status, message }, index) => {
          const date = timestamp === undefined ? Number.NaN : Date.parse(timestamp);
          const valid = Number.isFinite(date);
          const label = richText ? type : WORKER_EVENT_LABELS.get(type) ?? type;
          const phaseLabel = phase === undefined ? undefined : PHASE_LABELS.get(phase);
          return (
            <li key={`${index}:${timestamp}:${type}`}>
              <time dateTime={valid ? timestamp : undefined}>{valid ? TIME.format(date) : ''}</time>
              <div>
                <strong>{[step, label, phaseLabel, status].filter(Boolean).join(' · ')}</strong>
                {message !== '' && (richText && type !== 'Tool' ? <MarkdownView text={message} /> : <p className="raw-log">{message}</p>)}
              </div>
            </li>
          );
        })}
      </ol>
      <div className="actions">
        <p id="agent-status" className="small" role="status">{error ?? statusMessage}</p>
        {error !== undefined && <button type="button" aria-label="Retry loading execution log" onClick={onRetry}>Retry</button>}
      </div>
    </>
  );
}
