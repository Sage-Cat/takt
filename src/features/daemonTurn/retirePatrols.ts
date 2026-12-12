import { deleteManagerEvent, readManagerEvents } from '../../infra/goals/events.js';

/** Old Goal Unit patrol does not carry over to the new repository. */
export function retirePendingPatrols(repositoryDirectory: string): number {
  let retired = 0;
  for (const saved of readManagerEvents(repositoryDirectory)) {
    if (saved.event.kind !== 'patrol') continue;
    deleteManagerEvent(saved);
    retired++;
  }
  return retired;
}
