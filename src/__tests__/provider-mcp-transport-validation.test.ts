import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
// New modules under test (implemented in the following `implement` step).
import { createMcpAdapter, type ResolvedMcpServers } from '../infra/providers/mcp/index.js';
import { getProvider } from '../infra/providers/index.js';

/**
 * Content complete (see plan. md):
 * - `MCP-TRANSPORT-VALIDATE` (Requirements 29,30,69,70,108)
 *   - Empty servers are treated as M.C.P. disabled.
 *   - Unrecognized adder/ transplicator name / server / handle transport/ runtime. yamm_path)
 *   - I'm not going to rule it out.
 *   - Do away with the log.info of the current/ kloo/ pilot
 *
 * Examples:
 *   - Guess unrecognized transport to stdio
 *   - Unsupported provider  mcpServers  log.info Ignore
 *   - I'll shut down the server.
 */

function serversWith(overrides: ResolvedMcpServers['servers']): ResolvedMcpServers {
  return {
    enabled: true,
    servers: overrides,
    serverNames: Object.keys(overrides).sort(),
    identity: Object.keys(overrides).sort().join(','),
  };
}

describe('ProviderMcpAdapter transport validation (MCP-TRANSPORT-VALIDATE)', () => {
  it('Give an empty server set, when valid, and then it is MCP-disable and does not roll (reques 29)', () => {
    const adapter = createMcpAdapter('claude-sdk');
    const empty: ResolvedMcpServers = { enabled: false, servers: {}, serverNames: [], identity: '' };
    expect(() => adapter.validate(empty)).not.toThrow();
  });

  it('Given a codex adapter and an sse server, When validated, Then it fails fast naming provider/server/transport and supported transports', () => {
    const adapter = createMcpAdapter('codex');
    const servers = serversWith({
      'legacy-events': { type: 'sse', url: 'http://legacy.local/sse' },
    });
    expect(() => adapter.validate(servers)).toThrow(/codex/);
    expect(() => adapter.validate(servers)).toThrow(/legacy-events/);
    expect(() => adapter.validate(servers)).toThrow(/sse/);
    // Error must list the supported transports so the user knows what to switch to.
    expect(() => adapter.validate(servers)).toThrow(/stdio|http/);
  });

  it('Given a codex adapter and an sse server, When validated, Then the error includes the runtime.yaml source path', () => {
    const adapter = createMcpAdapter('codex');
    const servers = serversWith({
      'legacy-events': { type: 'sse', url: 'http://legacy.local/sse' },
    });
    // The adapter must receive a source path in context and include it in the error.
    expect(() =>
      adapter.validate(servers, { sourcePath: '<project>/.takt/runtime.yaml' }),
    ).toThrow(/runtime\.yaml/);
  });

  it('Given a codex abrasor and a stdio server, when valid, then it does not row (reques 41)', () => {
    const adapter = createMcpAdapter('codex');
    const servers = serversWith({
      'local-tools': { type: 'stdio', command: 'srv' },
    });
    expect(() => adapter.validate(servers)).not.toThrow();
  });

  it('Getting a codex and an http server, when valid, then it does not row (QS 42)', () => {
    const adapter = createMcpAdapter('codex');
    const servers = serversWith({
      'remote-tools': { type: 'http', url: 'https://example.com/mcp' },
    });
    expect(() => adapter.validate(servers)).not.toThrow();
  });

  it('Given an opencode adapter and an sse server, When validated, Then it fails fast (opencode supports local/remote only)', () => {
    const adapter = createMcpAdapter('opencode');
    const servers = serversWith({
      'legacy-events': { type: 'sse', url: 'http://legacy.local/sse' },
    });
    expect(() => adapter.validate(servers)).toThrow(/opencode/);
    expect(() => adapter.validate(servers)).toThrow(/sse/);
  });

  it('Give a clauude-sdk anchorter and all three transfers, when valid, then it accepts them (1531)', () => {
    const adapter = createMcpAdapter('claude-sdk');
    const servers = serversWith({
      stdio: { type: 'stdio', command: 'srv' },
      sse: { type: 'sse', url: 'http://x/sse' },
      http: { type: 'http', url: 'https://x/mcp' },
    });
    expect(() => adapter.validate(servers)).not.toThrow();
  });

  it('Given a codex adapter, When an unsupported server is mixed with supported servers, Then it fails for the unsupported one and does NOT silently drop it', () => {
    const adapter = createMcpAdapter('codex');
    const servers = serversWith({
      supported: { type: 'stdio', command: 'srv' },
      unsupported: { type: 'sse', url: 'http://x/sse' },
    });
    expect(() => adapter.validate(servers)).toThrow(/unsupported/);
  });

  it.each(['cursor', 'copilot'] as const)('Given the %s provider adapter, When a stdio server is assigned, Then validation accepts it and preparation materializes it instead of dropping it (Requirements 30,108)', async (provider) => {
    const adapter = createMcpAdapter(provider);
    const servers = serversWith({
      'common-tools': { type: 'stdio', command: 'srv' },
    });
    expect(() => adapter.validate(servers)).not.toThrow();
    const prepared = await adapter.prepare(servers, { cwd: '/tmp/provider-mcp-transport-validation' });
    try {
      // The assigned server must survive into the materialized provider
      // config with its transport intact — not merely produce some artifact.
      const configPath = prepared.path ?? join(prepared.configRoot ?? '', '.cursor', 'mcp.json');
      const payload = JSON.parse(readFileSync(configPath, 'utf-8')) as {
        mcpServers?: Record<string, { command?: string }>;
      };
      expect(payload.mcpServers?.['common-tools']?.command).toBe('srv');
    } finally {
      await prepared.dispose();
    }
  });

  it('Give a promise that does not report a transfer in its capacity, when validating that transfer, and then the arbiters fly fast rather than maneuvers (reques 70)', () => {
    const codexProvider = getProvider('codex');
    const supported = codexProvider.supportedMcpTransports;
    expect(supported?.has('sse')).toBe(false);
    // The adapter must reject sse, not convert it to http silently.
    const adapter = createMcpAdapter('codex');
    const servers = serversWith({
      'legacy-events': { type: 'sse', url: 'http://legacy.local/sse' },
    });
    expect(() => adapter.validate(servers)).toThrow(/sse/);
  });

  it('Given the kiro provider adapter, When a server is assigned, Then validation fails fast instead of passing a nonexistent kiro-cli flag', async () => {
    const adapter = createMcpAdapter('kiro');
    const servers = serversWith({
      'common-tools': { type: 'stdio', command: 'srv' },
    });
    expect(() => adapter.validate(servers)).toThrow(/Provider "kiro"/);
    await expect(adapter.prepare(servers, { cwd: '/tmp/provider-mcp-transport-validation' }))
      .rejects.toThrow(/Supported transports: \(none\)/);
  });

  it('Given an MCP-incompatible provider, When validating an assigned server, Then the unified error names provider/server/transport/source', () => {
    const adapter = createMcpAdapter('pi');
    const servers = serversWith({
      'local-tools': { type: 'stdio', command: 'srv' },
    });
    const validate = (): void => adapter.validate(servers, {
      sourcePath: '<project>/.takt/runtime.yaml',
    });
    expect(validate).toThrow(/Provider "pi"/);
    expect(validate).toThrow(/local-tools/);
    expect(validate).toThrow(/stdio/);
    expect(validate).toThrow(/Supported transports: \(none\)/);
    expect(validate).toThrow(/runtime\.yaml/);
  });
});
