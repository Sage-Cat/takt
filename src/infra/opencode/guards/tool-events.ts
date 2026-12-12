import type { OpenCodeStreamEvent, OpenCodeToolPart } from '../OpenCodeStreamHandler.js';

export interface OpenCodeToolRejection {
  tool: string;
  error: string;
}

/**
 * Check fields where downsided / guard will touch unreservedly.
 *
 * sessionID And I said, ”Well, what do you mean?” string”Only request. Event side
 * `properties.sessionID`)It’s only on paper payload If you drop it, the tool call is
 * It's not observed as in-light, it's not observed as in-light.
 * becomes heavier breaking. The key when missing is call Inside callID That’s why I’m here.
 */
function isOpenCodeToolPart(part: object): part is OpenCodeToolPart {
  const candidate = part as Partial<OpenCodeToolPart>;
  if (candidate.type !== 'tool' || typeof candidate.tool !== 'string') return false;
  if (candidate.sessionID !== undefined && typeof candidate.sessionID !== 'string') return false;
  if (typeof candidate.callID !== 'string' && typeof candidate.id !== 'string') return false;
  const state: unknown = candidate.state;
  if (typeof state !== 'object' || state === null) return false;
  return typeof (state as { status?: unknown }).status === 'string';
}

export function readOpenCodeToolPart(event: OpenCodeStreamEvent): OpenCodeToolPart | undefined {
  if (event.type !== 'message.part.updated') return undefined;
  // Properties / part is a value from the proviser, so it doesn't fall even if the model doesn't match.
  const properties: unknown = event.properties;
  if (typeof properties !== 'object' || properties === null) return undefined;
  const part: unknown = (properties as { part?: unknown }).part;
  if (typeof part !== 'object' || part === null) return undefined;
  return isOpenCodeToolPart(part) ? part : undefined;
}

/**
 * The unique key to the tool call. It's used for different effects, so it can't be loosed on either side.
 * We're not going to do that. We're not going to do that.
 * Accessed transfers are added
 * If wrong, use it for cutting off healthy executions or for stopping idol detection.
 */
export function openCodeToolCallKey(toolPart: OpenCodeToolPart): string {
  return `${toolPart.sessionID}\0${toolPart.callID || toolPart.id}`;
}

export function isOpenCodeToolTerminal(toolPart: OpenCodeToolPart): boolean {
  return toolPart.state.status === 'completed' || toolPart.state.status === 'error';
}

export function extractOpenCodeToolRejection(
  toolPart: OpenCodeToolPart,
): OpenCodeToolRejection | undefined {
  if (toolPart.state.status === 'error') {
    return { tool: toolPart.tool, error: toolPart.state.error };
  }
  if (toolPart.tool !== 'invalid' || toolPart.state.status !== 'completed') {
    return undefined;
  }
  const input = toolPart.state.input as { tool?: unknown; error?: unknown };
  const attemptedTool = typeof input.tool === 'string' ? input.tool : 'invalid';
  const error = typeof input.error === 'string'
    ? input.error
    : toolPart.state.output;
  return { tool: attemptedTool, error };
}

export function isCompletedToolFailure(toolPart: OpenCodeToolPart): boolean {
  if (toolPart.state.status !== 'completed') return false;
  if (toolPart.tool === 'invalid') return true;
  const metadata = toolPart.state.metadata;
  if (metadata === undefined || !Object.prototype.hasOwnProperty.call(metadata, 'exit')) {
    return false;
  }
  const exit = metadata.exit;
  return (typeof exit === 'number' && exit !== 0) || exit === null;
}

export function toolTerminalResult(toolPart: OpenCodeToolPart): unknown {
  return toolPart.state.status === 'error'
    ? toolPart.state.error
    : toolPart.state.status === 'completed'
      ? toolPart.state.output
      : undefined;
}
