/**
 * Recover the available tool list from the server's rejection message.
 * Exclude the internal invalid tool even when the server lists it.
 * Return undefined when no reliable list can be parsed.
 */
const SERVER_TOOL_NAME_PATTERN = /^[a-z][a-z0-9_-]*$/i;

export function parseServerAvailableTools(message: string): string[] | undefined {
  // Capture the complete list through the end of the message, with an optional
  // final period. Stopping at the first period can accept a truncated tool name.
  const match = /Available tools:\s*(.+?)\.?\s*$/i.exec(message);
  const body = match?.[1];
  if (!body) {
    return undefined;
  }
  const tokens = body.split(',').map((token) => token.trim());
  // Validate every entry. Reject the entire list if an entry is malformed
  // or if the server explicitly reports that no tools are available.
  if (tokens.length === 0) {
    return undefined;
  }
  if (tokens.some((token) => !SERVER_TOOL_NAME_PATTERN.test(token) || token.toLowerCase() === 'none')) {
    return undefined;
  }
  // Exclude the internal 'invalid' tool regardless of capitalization.
  const tools = tokens.filter((token) => token.toLowerCase() !== 'invalid');
  return tools.length > 0 ? tools.sort() : undefined;
}
