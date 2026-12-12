/**
 * OpenCode error sentence:
 * From a, b, c1, remove the available tool list that the server will report.
 * We're going to have to do that. We're going to do that.
 * I'm going to include it in my list, but the model shouldn't call it. I'm going to exclude it.
 * If you're not able to parse the form, then you're going to have to use an undefined tool list.
 * Not to be determined.
 */
const SERVER_TOOL_NAME_PATTERN = /^[a-z][a-z0-9_-]*$/i;

export function parseServerAvailableTools(message: string): string[] | undefined {
  // The list ends with the end of the message and the end of the period.
  // I'm going to have to cut "n" up "n" into "neg."
  const match = /Available tools:\s*(.+?)\.?\s*$/i.exec(message);
  const body = match?.[1];
  if (!body) {
    return undefined;
  }
  const tokens = body.split(',').map((token) => token.trim());
  // Check all tokens in a tool name grammar, and destroy the entire list if none of them are signed.
  // It's called "bash; read."
  // You won't return the tool (not the tool name) as an parse success.
  if (tokens.length === 0) {
    return undefined;
  }
  if (tokens.some((token) => !SERVER_TOOL_NAME_PATTERN.test(token) || token.toLowerCase() === 'none')) {
    return undefined;
  }
  // 'invalid' is excluded by a pseudo case-free tool within the server.
  const tools = tokens.filter((token) => token.toLowerCase() !== 'invalid');
  return tools.length > 0 ? tools.sort() : undefined;
}
