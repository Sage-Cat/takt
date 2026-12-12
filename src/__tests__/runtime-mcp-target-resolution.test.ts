import { describe, expect, it } from 'vitest';
// New module under test (implemented in the following `implement` step).
import {
  resolveMcpAssignment,
  type McpAssignmentSection,
  type AgentExecutionContext,
} from '../infra/config/runtime-provider/mcp-assignment.js';

/**
 * Content complete (see plan. md):
 * - `MCP-RESOLVE` (Requirements 4-11,103-106)
 *   - effective servers = defaults.servers + matched targets.servers − matched targets.exclude
 *   - The server name will be duplicated.
 *   - Exclude takes priority over admin.
 *   - If target contains an unknown server name
 *   - `mcp.servers` not enabled only if defined
 *   - Four different types of targetpersons / tags / steps / internal_ass)
 *   - step  `<leaf-workflow-name>/<step-name>` Full Qualification Name
 *   - `workflow_call` Control node step target Not applicable
 *   - internal_agents target  `selector` Common exclude Apply only
 *
 * Examples:
 *   - Exclude later than advanced
 *   - Ignore unknown server → do not fail-fast
 *   - I'll use a middle workinglow name.
 *   - `workflow_call` step Contact Us → should be excluded
 *   - `mcp.servers` Enable by Just Defined → defaults/targets You need to assign
 */

function baseServers(): McpAssignmentSection['servers'] {
  return {
    common: { type: 'stdio', command: 'common-srv' },
    github: { type: 'http', url: 'https://api.github.com/mcp/' },
    legacy: { type: 'sse', url: 'http://legacy.local/sse' },
  };
}

function baseContext(overrides: Partial<AgentExecutionContext> = {}): AgentExecutionContext {
  return {
    persona: 'coder',
    tags: [],
    stepQualifiedName: 'default/plan',
    isWorkflowCallNode: false,
    isInternalAgent: false,
    ...overrides,
  };
}

describe('resolveMcpAssignment — target resolution (MCP-RESOLVE)', () => {
  it('Given defaults only, When resolved, Then effective servers are defaults.servers', () => {
    const section: McpAssignmentSection = {
      servers: baseServers(),
      defaults: { servers: ['common'] },
    };
    const result = resolveMcpAssignment(section, baseContext());
    expect(result.serverNames).toEqual(['common']);
  });

  it('Given defaults + matched persona target, When resolved, Then union is effective', () => {
    const section: McpAssignmentSection = {
      servers: baseServers(),
      defaults: { servers: ['common'] },
      targets: { personas: { 'release-manager': { servers: ['github'] } } },
    };
    const result = resolveMcpAssignment(section, baseContext({ persona: 'release-manager' }));
    expect(result.serverNames.sort()).toEqual(['common', 'github']);
  });

  it('Given defaults + matched tag target, When resolved, Then union is effective', () => {
    const section: McpAssignmentSection = {
      servers: baseServers(),
      defaults: { servers: ['common'] },
      targets: { tags: { github: { servers: ['github'] } } },
    };
    const result = resolveMcpAssignment(section, baseContext({ tags: ['github'] }));
    expect(result.serverNames.sort()).toEqual(['common', 'github']);
  });

  it('Given defaults + matched step target (fully-qualified name), When resolved, Then union is effective', () => {
    const section: McpAssignmentSection = {
      servers: baseServers(),
      defaults: { servers: ['common'] },
      targets: { steps: { 'release/create-pr': { servers: ['github'] } } },
    };
    const result = resolveMcpAssignment(section, baseContext({ stepQualifiedName: 'release/create-pr' }));
    expect(result.serverNames.sort()).toEqual(['common', 'github']);
  });

  it('Given a step target with a non-matching name, When resolved, Then the step target is not applied', () => {
    const section: McpAssignmentSection = {
      servers: baseServers(),
      defaults: { servers: ['common'] },
      targets: { steps: { 'release/create-pr': { servers: ['github'] } } },
    };
    const result = resolveMcpAssignment(section, baseContext({ stepQualifiedName: 'release/other-step' }));
    expect(result.serverNames).toEqual(['common']);
  });

  it('Given a step target using a leaf-workflow-qualified name, When resolved, Then only the leaf name matches', () => {
    const section: McpAssignmentSection = {
      servers: baseServers(),
      defaults: { servers: ['common'] },
      targets: { steps: { 'release/create-pr': { servers: ['github'] } } },
    };
    // Intermediate workflow name must not match; only the fully-qualified leaf name.
    const result = resolveMcpAssignment(section, baseContext({ stepQualifiedName: 'parent/release/create-pr' }));
    expect(result.serverNames).toEqual(['common']);
  });

  it('Give a workflow_call node, when reserved, and then step arguments do not apply (requested 106)', () => {
    const section: McpAssignmentSection = {
      servers: baseServers(),
      defaults: { servers: ['common'] },
      targets: { steps: { 'release/create-pr': { servers: ['github'] } } },
    };
    const result = resolveMcpAssignment(
      section,
      baseContext({ stepQualifiedName: 'release/create-pr', isWorkflowCallNode: true }),
    );
    expect(result.serverNames).toEqual(['common']);
  });

  it('Give exception on persona target, When reserved, Then excluded ws over advance (requested 11)', () => {
    const section: McpAssignmentSection = {
      servers: baseServers(),
      defaults: { servers: ['common'] },
      targets: {
        personas: { coder: { servers: ['github'], exclude: ['common'] } },
      },
    };
    const result = resolveMcpAssignment(section, baseContext({ persona: 'coder' }));
    // exclude removes common even though it is in defaults.
    expect(result.serverNames).toEqual(['github']);
  });

  it('Given exclude on tag target, When resolved, Then exclude wins over addition', () => {
    const section: McpAssignmentSection = {
      servers: baseServers(),
      defaults: { servers: ['common', 'github'] },
      targets: { tags: { redact: { exclude: ['common'] } } },
    };
    const result = resolveMcpAssignment(section, baseContext({ tags: ['redact'] }));
    expect(result.serverNames.sort()).toEqual(['github']);
  });

  it('Given exclude on step target, When resolved, Then exclude wins over addition', () => {
    const section: McpAssignmentSection = {
      servers: baseServers(),
      defaults: { servers: ['common', 'github'] },
      targets: { steps: { 'release/create-pr': { exclude: ['common'] } } },
    };
    const result = resolveMcpAssignment(section, baseContext({ stepQualifiedName: 'release/create-pr' }));
    expect(result.serverNames.sort()).toEqual(['github']);
  });

  it('Give sensitive server names, when reserved, and Then depreciates are removed (reques 10)', () => {
    const section: McpAssignmentSection = {
      servers: baseServers(),
      defaults: { servers: ['common', 'common'] },
      targets: { personas: { coder: { servers: ['common'] } } },
    };
    const result = resolveMcpAssignment(section, baseContext({ persona: 'coder' }));
    expect(result.serverNames).toEqual(['common']);
  });

  it('Give a target referencing an unknown server, when reserved, then it fails fast (15)', () => {
    const section: McpAssignmentSection = {
      servers: baseServers(),
      defaults: { servers: ['common'] },
      targets: { personas: { coder: { servers: ['missing-target'] } } },
    };
    expect(() => resolveMcpAssignment(section, baseContext({ persona: 'coder' }))).toThrow(
      'MCP target personas.coder.servers references unknown server "missing-target"',
    );
  });

  it('Give defaults referencing an unknown server, when reserved, then it fails fast (15)', () => {
    const section: McpAssignmentSection = {
      servers: baseServers(),
      defaults: { servers: ['missing-default'] },
    };
    expect(() => resolveMcpAssignment(section, baseContext())).toThrow(
      'MCP target defaults.servers references unknown server "missing-default"',
    );
  });

  it('Give an Excluded Referencing an unknown server, when reserved, then it fails fast (15)', () => {
    const section: McpAssignmentSection = {
      servers: baseServers(),
      defaults: { servers: ['common'] },
      targets: { personas: { coder: { exclude: ['missing-exclude'] } } },
    };
    expect(() => resolveMcpAssignment(section, baseContext({ persona: 'coder' }))).toThrow(
      'MCP target personas.coder.exclude references unknown server "missing-exclude"',
    );
  });

  it('Giveners defined but not signed, when reserved, and then they are non-available (reques13)', () => {
    const section: McpAssignmentSection = {
      servers: baseServers(),
      // no defaults, no matching targets
    };
    const result = resolveMcpAssignment(section, baseContext({ persona: 'nobody' }));
    expect(result.serverNames).toEqual([]);
  });

  it('Gively server set, when reserved, Then it is MCP-disable (Q.29)', () => {
    const section: McpAssignmentSection = {
      servers: baseServers(),
      defaults: { servers: [] },
    };
    const result = resolveMcpAssignment(section, baseContext());
    expect(result.serverNames).toEqual([]);
    expect(result.enabled).toBe(false);
  });

  it('Given internal_agents.selector.exclude, When resolving an internal agent, Then the common exclude applies', () => {
    const section: McpAssignmentSection = {
      servers: baseServers(),
      defaults: { servers: ['common'] },
      targets: { internal_agents: { selector: { exclude: ['common'] } } },
    };
    const result = resolveMcpAssignment(
      section,
      baseContext({ isInternalAgent: true }),
    );
    expect(result.serverNames).toEqual([]);
  });

  it('Given internal_agents.selector.exclude, When resolving a normal agent, Then the exclude does NOT apply', () => {
    const section: McpAssignmentSection = {
      servers: baseServers(),
      defaults: { servers: ['common'] },
      targets: { internal_agents: { selector: { exclude: ['common'] } } },
    };
    const result = resolveMcpAssignment(section, baseContext({ isInternalAgent: false }));
    expect(result.serverNames).toEqual(['common']);
  });

  it('Given multiple matching targets (persona + tag + step), When resolved, Then all additions and excludes are applied', () => {
    const section: McpAssignmentSection = {
      servers: baseServers(),
      defaults: { servers: ['common'] },
      targets: {
        personas: { coder: { servers: ['github'] } },
        tags: { legacy: { servers: ['legacy'] } },
        steps: { 'default/plan': { exclude: ['common'] } },
      },
    };
    const result = resolveMcpAssignment(
      section,
      baseContext({ persona: 'coder', tags: ['legacy'], stepQualifiedName: 'default/plan' }),
    );
    // additions: github + legacy ; exclude: common (step target)
    expect(result.serverNames.sort()).toEqual(['github', 'legacy']);
  });

  it('Given no defaults and no matching target, When resolved, Then the result is MCP-disabled', () => {
    const section: McpAssignmentSection = {
      servers: baseServers(),
    };
    const result = resolveMcpAssignment(section, baseContext({ persona: 'nobody' }));
    expect(result.serverNames).toEqual([]);
    expect(result.enabled).toBe(false);
  });
});
