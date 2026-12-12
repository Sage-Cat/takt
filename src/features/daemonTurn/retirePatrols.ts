import { deleteManagerEvent, readManagerEvents } from '../../infra/goals/events.js';

/** Discard legacy per-goal patrol schedules when switching to per-repository schedules. */
export function retirePendingPatrols(repositoryDirectory: string): number {
  let retired = 0;
  for (const saved of readManagerEvents(repositoryDirectory)) {
    if (saved.event.kind !== 'patrol') continue;
    deleteManagerEvent(saved);
    retired++;
  }
  return retired;
}
