import { DIRECTOR } from './director-target.js';
import { DIRECTOR_COMMAND_BYTE_LIMIT, DIRECTOR_TEXT_LIMIT } from '../../../src/shared/types/director-command-limits.js';
import { getDirectorAcceptance, sendDirectorCommand } from '../../public/api.js';
import type { DirectorCommand } from '../../../src/features/web-ui/director-api.js';

type SavedCommand = Exclude<DirectorCommand, { kind: 'interrupt-response' }>;
export type AcceptanceReference = { id: string; target?: string };
export const UNCONFIRMED_ACCEPTANCE = 'Could not confirm that the submission was accepted.';

export function prepareSubmission<T extends SavedCommand>(command: T, supported: boolean): T {
  return supported ? { ...command, clientOperationId: crypto.randomUUID() } : command;
}

export function acceptanceReference(command: SavedCommand): AcceptanceReference | undefined {
  if (command.clientOperationId === undefined) return undefined;
  const target = command.kind === 'create-proposal' || command.kind === 'delete-goal' ? DIRECTOR : 'target' in command ? command.target : undefined;
  return { id: command.clientOperationId, target };
}

class InputRejection extends Error {
  constructor(readonly status: 400 | 413, message: string) { super(message); }
}

function encodeImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const fail = () => reject(new InputRejection(400, 'Could not load the pasted image.'));
    reader.onerror = fail;
    reader.onabort = fail;
    reader.onload = () => {
      if (typeof reader.result !== 'string') return fail();
      resolve(reader.result.slice(reader.result.indexOf(',') + 1));
    };
    reader.readAsDataURL(file);
  });
}

export async function sendSavedCommand(command: SavedCommand, images: readonly File[] = []) {
  if ('text' in command && command.text !== undefined && command.text.length > DIRECTOR_TEXT_LIMIT) {
    throw new InputRejection(400, 'The message is too long. Shorten it and try again.');
  }
  if (new TextEncoder().encode(JSON.stringify(command)).byteLength > DIRECTOR_COMMAND_BYTE_LIMIT) {
    throw new InputRejection(413, 'The message exceeds the size limit. Shorten it and try again.');
  }
  return sendDirectorCommand(command, images.length === 0 ? undefined : await Promise.all(images.map(encodeImage)));
}

function httpStatus(error: unknown): number | undefined {
  return error instanceof Error && 'status' in error && typeof error.status === 'number' ? error.status : undefined;
}

export function isDefinitiveRejection(error: unknown, retry: boolean): boolean {
  const status = httpStatus(error);
  if (status === 400 || status === 413) return true;
  return !retry && status !== undefined && [401, 403, 404, 409, 415, 422].includes(status);
}

export async function checkAcceptance(reference: AcceptanceReference, lifetime?: AbortSignal) {
  const deadline = AbortSignal.timeout(10_000);
  const result = await getDirectorAcceptance(reference, lifetime === undefined ? deadline : AbortSignal.any([deadline, lifetime]));
  return result.status === 'accepted' ? result.receipt : undefined;
}

export const RELEASE_UNCONFIRMED_LABEL = 'Stop waiting for confirmation';

export function confirmReleaseWithoutReceipt(): boolean {
  return window.confirm('Submission status is unknown. Check the conversation or current status to avoid submitting twice. Stop waiting for confirmation?');
}
