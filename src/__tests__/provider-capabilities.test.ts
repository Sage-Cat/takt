import { describe, expect, it } from 'vitest';
import {
  providerKeepsAllowedToolWithoutEdit,
  providerSupportsAllowedTools,
  providerSupportsClaudeAllowedTools,
  providerSupportsMaxTurns,
  providerSupportsMcpServers,
  providerSupportsNativeImageInput,
  providerSupportsStructuredOutput,
} from '../infra/providers/provider-capabilities.js';

describe('provider capabilities module boundary', () => {
  it('Provider-neutral allowedTools capbility allows opencode and rejects command and codex', () => {
    expect(providerSupportsAllowedTools('claude')).toBe(true);
    expect(providerSupportsAllowedTools('opencode')).toBe(true);
    expect(providerSupportsAllowedTools('pi')).toBe(true);
    expect(providerSupportsAllowedTools('cursor')).toBe(false);
    expect(providerSupportsAllowedTools('codex')).toBe(false);
  });

  it('Keep existing capbility contracts with claude allowedTools and mmp_serresert', () => {
    expect(providerSupportsClaudeAllowedTools('claude')).toBe(true);
    expect(providerSupportsClaudeAllowedTools('opencode')).toBe(false);
    expect(providerSupportsMcpServers('claude')).toBe(true);
    // issue #1137: provider capability is now declared per-provider, so opencode also supports MCP servers.
    expect(providerSupportsMcpServers('opencode')).toBe(true);
  });

  it('mcp_servers  allowedTools Like provider PERSONAL DISCLOSURE capability Manage with', () => {
    expect(providerSupportsAllowedTools('claude')).toBe(true);
    expect(providerSupportsMcpServers('claude')).toBe(true);
    expect(providerSupportsAllowedTools('opencode')).toBe(true);
    // issue #1137: MCP capability is declared per-provider via supportedMcpTransports.
    expect(providerSupportsMcpServers('opencode')).toBe(true);
    expect(providerSupportsAllowedTools('pi')).toBe(true);
    expect(providerSupportsMcpServers('pi')).toBe(false);
    expect(providerSupportsAllowedTools('cursor')).toBe(false);
    // issue #1137: cursor declares MCP transports for runtime assignment.
    expect(providerSupportsMcpServers('cursor')).toBe(true);
    expect(providerSupportsAllowedTools('codex')).toBe(false);
    // issue #1137: codex declares MCP transports for runtime assignment.
    expect(providerSupportsMcpServers('codex')).toBe(true);
    expect(providerSupportsAllowedTools('deepseek-harness')).toBe(false);
    expect(providerSupportsMcpServers('deepseek-harness')).toBe(false);
  });

  it('maxTurns capability  SDK payload Contact Us provider to explicitly reject', () => {
    expect(providerSupportsMaxTurns('claude')).toBe(true);
    expect(providerSupportsMaxTurns('claude-terminal')).toBe(false);
    expect(providerSupportsMaxTurns('opencode')).toBe(false);
    expect(providerSupportsMaxTurns('pi')).toBe(false);
    expect(providerSupportsMaxTurns('deepseek-harness')).toBe(false);
  });

  it('Natural image information allows only the profiler to pass real images to SDK', () => {
    expect(providerSupportsNativeImageInput('codex')).toBe(true);
    expect(providerSupportsNativeImageInput('claude-sdk')).toBe(true);
    expect(providerSupportsNativeImageInput('claude')).toBe(true);
    expect(providerSupportsNativeImageInput('claude-headless')).toBe(false);
    expect(providerSupportsNativeImageInput('claude-terminal')).toBe(false);
    expect(providerSupportsNativeImageInput('opencode')).toBe(false);
    expect(providerSupportsNativeImageInput('pi')).toBe(true);
    expect(providerSupportsNativeImageInput('deepseek-harness')).toBe(false);
  });

  it('Pi and DeepSeter Harness do not support expanded output', () => {
    expect(providerSupportsStructuredOutput('pi')).toBe(false);
    expect(providerSupportsStructuredOutput('deepseek-harness')).toBe(false);
  });

  it('Unedited step  allowedTools - What’s the verdict? provider capability Close to the border', () => {
    expect(providerKeepsAllowedToolWithoutEdit('opencode', 'apply_patch')).toBe(false);
    expect(providerKeepsAllowedToolWithoutEdit('opencode', 'Edit')).toBe(false);
    expect(providerKeepsAllowedToolWithoutEdit('opencode', 'read')).toBe(true);
    expect(providerKeepsAllowedToolWithoutEdit('claude', 'Write')).toBe(false);
    expect(providerKeepsAllowedToolWithoutEdit('codex', 'Write')).toBe(true);
  });
});
