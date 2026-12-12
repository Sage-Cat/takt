import { describe, expect, it } from 'vitest';
// New module under test (implemented in the following `implement` step).
// Import errors here are expected until then.
import { RuntimeProviderFileSchema } from '../infra/config/runtime-provider/schema.js';

/**
 * Content complete (see plan. md):
 * - `MCP-SCHEMA` (Requirements 1,2,3,101,103,104)
 *   - `mcp` section `provider` Top Levels sibling Let’s go parse Done
 *   - `mcp` section `provider` Without alone active Can be judged shape Keep
 *   - `mcp.servers`  stdio/sse/http server I can define
 *   - `mcp.defaults.servers`  string Get an array
 *   - `mcp.targets`  personas/tags/steps/internal_agents  4 Only Seeds Allowed
 *   - `internal_agents` target  `selector` Key Distribution `exclude` only
 *   - `mcp` section `provider.targets` Not allowed to be placed under the distribution
 *
 * Examples:
 *   - `mcp`  `provider.targets` Contact Us → reject
 *   - `mcp` active  `provider` active Must → This schema not inspected
 *     `mcp` alone parse by success `hasActiveMcpSection` Can be separated by side
 *   - Unknown target selector(`models` etc.)→ reject
 *   - `internal_agents.selector.exclude` Other `internal_agents` Fields → reject
 */

type LooseMcpDoc = {
  version?: unknown;
  mcp?: {
    servers?: Record<string, unknown>;
    defaults?: { servers?: unknown };
    targets?: {
      personas?: Record<string, unknown>;
      tags?: Record<string, unknown>;
      steps?: Record<string, unknown>;
      internal_agents?: Record<string, unknown>;
      models?: unknown;
    };
  };
};

function fullMcpExample(): LooseMcpDoc {
  return {
    version: 1,
    mcp: {
      servers: {
        'common-tools': { type: 'stdio', command: 'common-mcp-server', args: [], env: { API_TOKEN: '${COMMON_MCP_API_TOKEN}' } },
        github: { type: 'http', url: 'https://api.githubcopilot.com/mcp/', headers: { Authorization: 'Bearer ${GITHUB_TOKEN}' } },
      },
      defaults: { servers: ['common-tools'] },
      targets: {
        personas: { 'release-manager': { servers: ['github'] } },
        tags: { github: { servers: ['github'] } },
        steps: { 'release/create-pr': { servers: ['github'] } },
        internal_agents: { selector: { exclude: ['common-tools'] } },
      },
    },
  };
}

describe('RuntimeProviderFileSchema — mcp section (MCP-SCHEMA)', () => {
  it('Given the full order.md mcp example, When parsed, Then it is accepted', () => {
    const result = RuntimeProviderFileSchema.safeParse(fullMcpExample());
    expect(result.success).toBe(true);
  });

  it('Give mcp without profile, when parsed, then it is accepted (mmp inappended from agent, requirements2)', () => {
    const result = RuntimeProviderFileSchema.safeParse({
      version: 1,
      mcp: {
        servers: { tools: { command: 'srv' } },
        defaults: { servers: ['tools'] },
      },
    });
    expect(result.success).toBe(true);
  });

  it('Give a stdio server, when parsed, Then it is accepted (reques 3)', () => {
    const result = RuntimeProviderFileSchema.safeParse({
      version: 1,
      mcp: {
        servers: { s: { type: 'stdio', command: 'srv', args: ['-x'], env: { K: 'v' } } },
      },
    });
    expect(result.success).toBe(true);
  });

  it('Given an sser server, when parsed, Then it is accepted (reques 3)', () => {
    const result = RuntimeProviderFileSchema.safeParse({
      version: 1,
      mcp: {
        servers: { s: { type: 'sse', url: 'http://localhost:8080/sse', headers: { 'X-Key': 'v' } } },
      },
    });
    expect(result.success).toBe(true);
  });

  it('Given an http server, when parsed, Then it is accepted (reques 3)', () => {
    const result = RuntimeProviderFileSchema.safeParse({
      version: 1,
      mcp: {
        servers: { s: { type: 'http', url: 'http://localhost:3000/mcp' } },
      },
    });
    expect(result.success).toBe(true);
  });

  it('Give a stderio server with out application type, when parsed, then it defaults to stdio (Q3)', () => {
    const result = RuntimeProviderFileSchema.safeParse({
      version: 1,
      mcp: { servers: { s: { command: 'srv' } } },
    });
    expect(result.success).toBe(true);
  });

  it('Give mcp. defaults. server as string array, when parsed, and then it is accepted (4)', () => {
    const result = RuntimeProviderFileSchema.safeParse({
      version: 1,
      mcp: { servers: { a: { command: 'x' } }, defaults: { servers: ['a'] } },
    });
    expect(result.success).toBe(true);
  });

  it('Given arguments. personas with server array, when parsed, Then it is accepted (May 5)', () => {
    const result = RuntimeProviderFileSchema.safeParse({
      version: 1,
      mcp: {
        servers: { a: { command: 'x' } },
        targets: { personas: { rm: { servers: ['a'] } } },
      },
    });
    expect(result.success).toBe(true);
  });

  it('Given arguments. personas with Excluded array, when parsed, Then it is accepted (May 5)', () => {
    const result = RuntimeProviderFileSchema.safeParse({
      version: 1,
      mcp: {
        servers: { a: { command: 'x' } },
        targets: { personas: { rm: { exclude: ['a'] } } },
      },
    });
    expect(result.success).toBe(true);
  });

  it('Given arguments. tag with server+exclude, when parsed, Then it is accepted (request 6)', () => {
    const result = RuntimeProviderFileSchema.safeParse({
      version: 1,
      mcp: {
        servers: { a: { command: 'x' }, b: { command: 'y' } },
        targets: { tags: { github: { servers: ['a'], exclude: ['b'] } } },
      },
    });
    expect(result.success).toBe(true);
  });

  it('Given arguments. steps with full-qualified-name key, when parsed, then it is accepted (requested)', () => {
    const result = RuntimeProviderFileSchema.safeParse({
      version: 1,
      mcp: {
        servers: { a: { command: 'x' } },
        targets: { steps: { 'release/create-pr': { servers: ['a'] } } },
      },
    });
    expect(result.success).toBe(true);
  });

  it('Given arguments. internal_gas. selection.exclude, when parsed, then it is accepted (15,8,104)', () => {
    const result = RuntimeProviderFileSchema.safeParse({
      version: 1,
      mcp: {
        servers: { a: { command: 'x' } },
        targets: { internal_agents: { selector: { exclude: ['a'] } } },
      },
    });
    expect(result.success).toBe(true);
  });

  it('Give mcp.targets with an unknown selector, when parsed, and then it is returned (Q.103)', () => {
    const doc = fullMcpExample();
    (doc.mcp!.targets as { models?: unknown }).models = { foo: { servers: ['x'] } };
    const result = RuntimeProviderFileSchema.safeParse(doc);
    expect(result.success).toBe(false);
  });

  it('Given internal_asses with users (instruction of selector.exclude), when parsed, and then it is returned (requested 104)', () => {
    const doc = fullMcpExample();
    (doc.mcp!.targets!.internal_agents as { servers?: unknown }) = { servers: ['x'] };
    const result = RuntimeProviderFileSchema.safeParse(doc);
    expect(result.success).toBe(false);
  });

  it('If you want to know how to use this function, you need to know how to use this function', () => {
    const doc = fullMcpExample();
    (doc.mcp!.targets!.internal_agents as { exclude?: unknown }) = { exclude: ['x'] };
    const result = RuntimeProviderFileSchema.safeParse(doc);
    expect(result.success).toBe(false);
  });

  it('Give mcp under threat.targets, when parsed, and then it is returned (request 2: mcp is top-growing)', () => {
    const result = RuntimeProviderFileSchema.safeParse({
      version: 1,
      provider: { targets: { mcp: { servers: { a: { command: 'x' } } } } },
    });
    expect(result.success).toBe(false);
  });

  it('Given an unknown transfer type, when parsed, Then it is returned (request 3)', () => {
    const result = RuntimeProviderFileSchema.safeParse({
      version: 1,
      mcp: { servers: { s: { type: 'websocket', url: 'ws://x' } } },
    });
    expect(result.success).toBe(false);
  });

  it('Give an empty stone command, when parsed, Then it is returned (reques 3)', () => {
    const result = RuntimeProviderFileSchema.safeParse({
      version: 1,
      mcp: { servers: { s: { type: 'stdio', command: '' } } },
    });
    expect(result.success).toBe(false);
  });

  it('Give an sser server msing url, when parsed, Then it is returned (required 3)', () => {
    const result = RuntimeProviderFileSchema.safeParse({
      version: 1,
      mcp: { servers: { s: { type: 'sse' } } },
    });
    expect(result.success).toBe(false);
  });

  it('Give an http server with penty url, when parsed, Then it is returned (request 3)', () => {
    const result = RuntimeProviderFileSchema.safeParse({
      version: 1,
      mcp: { servers: { s: { type: 'http', url: '' } } },
    });
    expect(result.success).toBe(false);
  });

  it('Given a server entry with an unknown transport-specific key, When parsed, Then it is rejected', () => {
    const result = RuntimeProviderFileSchema.safeParse({
      version: 1,
      mcp: {
        servers: {
          stdio: { command: 'srv', unexpected: true },
          remote: { type: 'http', url: 'http://localhost/mcp', unexpected: true },
        },
      },
    });
    expect(result.success).toBe(false);
  });

  it('Given mcp as a non-object, When parsed, Then it is rejected', () => {
    expect(RuntimeProviderFileSchema.safeParse({ version: 1, mcp: [] }).success).toBe(false);
    expect(RuntimeProviderFileSchema.safeParse({ version: 1, mcp: null }).success).toBe(false);
  });

  it('Given mcp.defaults as a non-object, When parsed, Then it is rejected', () => {
    const result = RuntimeProviderFileSchema.safeParse({
      version: 1,
      mcp: { defaults: 'invalid' },
    });
    expect(result.success).toBe(false);
  });

  it('Give mcp. defaults. server as a non-array, when parsed, and then it is returned (8)', () => {
    const result = RuntimeProviderFileSchema.safeParse({
      version: 1,
      mcp: { defaults: { servers: 'invalid' } },
    });
    expect(result.success).toBe(false);
  });

  it('Given mcp.servers as a non-record, When parsed, Then it is rejected', () => {
    const result = RuntimeProviderFileSchema.safeParse({
      version: 1,
      mcp: { servers: 'invalid' },
    });
    expect(result.success).toBe(false);
  });

  it('Given an mcp-only file (no provider, no version), When parsed, Then it is rejected (version required)', () => {
    const result = RuntimeProviderFileSchema.safeParse({ mcp: { servers: { a: { command: 'x' } } } });
    expect(result.success).toBe(false);
  });

  it('Given mcp with extra unknown top-level key inside mcp, When parsed, Then strict rejects it', () => {
    const doc = fullMcpExample();
    (doc.mcp as { unknown_extra?: unknown }).unknown_extra = 'x';
    const result = RuntimeProviderFileSchema.safeParse(doc);
    expect(result.success).toBe(false);
  });
});
