import { createConnection, type Socket } from 'node:net';
import type { DaemonOwner } from '../../infra/daemon/owner.js';
import {
  conversationIpcEndpoint,
  DaemonIpcStateSchema,
  ipcStateMatchesOwner,
  readDaemonIpcState,
  type DaemonIpcState,
} from '../../infra/daemon/ipcEndpoint.js';
import { ConversationFrameDecoder, encodeConversationFrame } from './conversationFrames.js';
import { z } from 'zod/v4';

// The request ID is opaque to older daemons, which answer with the original owner-only response.
export const DIRECTOR_HELLO_ID = 'director-readiness';
const featureSchema = z.object({ inheritAgentOverrides: z.boolean(), workerStatus: z.boolean(), webOperationIds: z.literal(true).optional(),
  quintProposalVerification: z.literal(true).optional(), proposalIssueChoice: z.literal(true).optional(), proposalDiscussion: z.literal(true).optional(), directorGoalDeletion: z.literal(true).optional(),
  directorProposalBatch: z.literal(true).optional(), restartGeneration: z.uuid().optional() });
const helloResponse = z.object({ protocolVersion: z.literal(1), type: z.literal('response'), requestId: z.string(),
  result: z.object({ owner: DaemonIpcStateSchema.shape.owner, features: featureSchema.optional() }).strict() }).strict();
const negotiatedFeatures = new WeakMap<Socket, z.infer<typeof featureSchema>>();

export function conversationFeatures(socket: Socket) { return negotiatedFeatures.get(socket); }

export async function isConversationIpcReady(configDirectory: string, owner: DaemonOwner): Promise<boolean> {
  const socket = await connectConversationIpc(configDirectory, owner);
  if (socket === undefined) return false;
  socket.destroy();
  return true;
}

/** The call will possess the registration and release of the receiving process. */
export async function connectConversationIpc(configDirectory: string, owner: DaemonOwner, mode?: 'director'): Promise<Socket | undefined> {
  let state: DaemonIpcState | undefined;
  try { state = await readDaemonIpcState(configDirectory); }
  catch { return undefined; }
  if (state === undefined || !ipcStateMatchesOwner(state, owner)
    || state.endpoint !== conversationIpcEndpoint(configDirectory, process.platform, process.getuid?.() ?? 0)) return undefined;
  const requestId = mode === 'director' ? DIRECTOR_HELLO_ID : 'readiness';
  return new Promise((resolve) => {
    const socket = createConnection(state.endpoint);
    // Even if there is an error waiting for an inheritance, it doesn't happen without an unprocessed exception and closes the connection.
    socket.on('error', () => socket.destroy());
    let finished = false;
    const finish = (ready: boolean): void => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      socket.off('connect', onConnect);
      socket.off('data', onData);
      socket.off('error', onError);
      socket.off('close', onClose);
      if (ready) socket.pause();
      else socket.destroy();
      resolve(ready ? socket : undefined);
    };
    const timer = setTimeout(() => finish(false), 500);
    const decoder = new ConversationFrameDecoder();
    const onError = (): void => finish(false);
    const onClose = (): void => finish(false);
    const onConnect = (): void => {
      socket.write(encodeConversationFrame({ protocolVersion: 1, type: 'request', requestId,
        method: 'hello', params: { capability: state.capability } }));
    };
    const onData = (chunk: Buffer): void => {
      try {
        for (const value of decoder.decode(chunk)) {
          const response = helloResponse.parse(value);
          const ready = response.requestId === requestId && ipcStateMatchesOwner({ ...state, owner: response.result.owner }, owner);
          if (ready && response.result.features !== undefined) negotiatedFeatures.set(socket, response.result.features);
          finish(ready);
        }
      } catch { finish(false); }
    };
    socket.once('error', onError);
    socket.once('close', onClose);
    socket.once('connect', onConnect);
    socket.on('data', onData);
  });
}
