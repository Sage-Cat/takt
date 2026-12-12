export function parseMcpToolName(tool: string): { serverName: string; toolName: string } | undefined {
  const parts = tool.split('__');
  if (parts.length !== 3 || parts[0] !== 'mcp') return undefined;
  const serverName = parts[1]!;
  const toolName = parts[2]!;
  // The next neighbor can be interpreted either by the server or by the tool.
  if (serverName === '' || toolName === '' || serverName.endsWith('_') || toolName.startsWith('_')) {
    return undefined;
  }
  return { serverName, toolName };
}
