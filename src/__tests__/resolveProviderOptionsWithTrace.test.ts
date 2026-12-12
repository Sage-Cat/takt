import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { clearTaktEnv, restoreTaktEnv, type TaktEnvSnapshot } from './helpers/taktEnv.js';

const testId = randomUUID();
const testDir = join(tmpdir(), `takt-provider-trace-${testId}`);
const globalTaktDir = join(testDir, 'global-takt');
const globalConfigPath = join(globalTaktDir, 'config.yaml');

vi.mock('../infra/config/paths.js', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>();
  return {
    ...original,
    getGlobalConfigPath: () => globalConfigPath,
    getTaktDir: () => globalTaktDir,
  };
});

const {
  resolveProviderOptionsWithTrace,
  resolveNonWorkflowProviderOptions,
  invalidateAllResolvedConfigCache,
} = await import('../infra/config/resolveConfigValue.js');
const { invalidateGlobalConfigCache } = await import('../infra/config/global/globalConfig.js');
const { getProjectConfigDir } = await import('../infra/config/paths.js');
const { resolveEffectiveProviderOptions } = await import('../infra/config/providerOptions.js');

let taktEnvSnapshot: TaktEnvSnapshot;
const defaultCodexSkills = { repo: false, user: false } as const;
const defaultClaudeSkills = { enabled: false } as const;
const defaultOpenCodeSkills = { enabled: false } as const;

describe('resolveProviderOptionsWithTrace', () => {
  let projectDir: string;

  beforeEach(() => {
    taktEnvSnapshot = clearTaktEnv();
    projectDir = join(testDir, `project-${randomUUID()}`);
    mkdirSync(projectDir, { recursive: true });
    mkdirSync(globalTaktDir, { recursive: true });
    writeFileSync(globalConfigPath, 'language: en\n', 'utf-8');
    invalidateGlobalConfigCache();
    invalidateAllResolvedConfigCache();
  });

  afterEach(() => {
    invalidateGlobalConfigCache();
    invalidateAllResolvedConfigCache();
    rmSync(testDir, { recursive: true, force: true });
    restoreTaktEnv(taktEnvSnapshot);
  });

  it('Solve unspecified columns, Claude and OpenCode Killer settings as false', () => {
    const result = resolveProviderOptionsWithTrace(projectDir);

    expect(result.value).toEqual({
      codex: { skills: defaultCodexSkills },
      opencode: { skills: defaultOpenCodeSkills },
      claude: { skills: defaultClaudeSkills },
    });
    expect(result.source).toBe('default');
    expect(result.originResolver('codex.skills.repo')).toBe('default');
    expect(result.originResolver('codex.skills.user')).toBe('default');
    expect(result.originResolver('claude.skills.enabled')).toBe('default');
    expect(result.originResolver('opencode.skills.enabled')).toBe('default');
  });

  it('Reject unknown DeepSync option in non-workflow global settings', () => {
    writeFileSync(
      globalConfigPath,
      [
        'language: en',
        'provider_options:',
        '  deepseek_harness:',
        '    unsupported: true',
      ].join('\n'),
      'utf-8',
    );
    invalidateGlobalConfigCache();

    expect(() => resolveNonWorkflowProviderOptions(projectDir))
      .toThrow(/unsupported/iu);
  });

  it('Indexprofile env does not ask for copy permission control when selection is non-coding', () => {
    process.env.TAKT_PROVIDER_OPTIONS_CODEX_CONFIG_PROFILE = 'review';

    const options = resolveNonWorkflowProviderOptions(projectDir, undefined, undefined, 'opencode');

    expect(options?.codex?.configProfile).toBe('review');
    expect(() => resolveNonWorkflowProviderOptions(projectDir, undefined, undefined, 'codex'))
      .toThrow(/config_profile requires permission_control: codex/);
  });

  it('Dissociate the specified Skill settings according to solution results', () => {
    const first = resolveProviderOptionsWithTrace(projectDir);
    const firstCodexSkills = first.value?.codex?.skills;
    const firstClaudeSkills = first.value?.claude?.skills;
    expect(firstCodexSkills).toBeDefined();
    expect(firstClaudeSkills).toBeDefined();
    firstCodexSkills!.repo = true;
    firstClaudeSkills!.enabled = true;

    invalidateAllResolvedConfigCache();

    const second = resolveProviderOptionsWithTrace(projectDir);

    expect(second.value?.codex?.skills).toEqual(defaultCodexSkills);
    expect(second.value?.claude?.skills).toEqual(defaultClaudeSkills);
  });

  it('Solve call specific default with lower priority than clear settings', () => {
    const execDefaults = { repo: true, user: true };
    expect(resolveNonWorkflowProviderOptions(projectDir, undefined, execDefaults)).toEqual({
      codex: { skills: execDefaults },
      opencode: { skills: defaultOpenCodeSkills },
      claude: { skills: defaultClaudeSkills },
    });

    const configDir = getProjectConfigDir(projectDir);
    mkdirSync(configDir, { recursive: true });
    writeFileSync(
      join(configDir, 'config.yaml'),
      ['provider_options:', '  codex:', '    skills:', '      repo: false'].join('\n'),
      'utf-8',
    );
    invalidateAllResolvedConfigCache();

    expect(resolveNonWorkflowProviderOptions(projectDir, undefined, execDefaults)).toEqual({
      codex: { skills: { repo: false, user: true } },
      opencode: { skills: defaultOpenCodeSkills },
      claude: { skills: defaultClaudeSkills },
    });
  });

  it('Returns the source=env for the procedure agent_connections', () => {
    const configDir = getProjectConfigDir(projectDir);
    mkdirSync(configDir, { recursive: true });
    writeFileSync(
      join(configDir, 'config.yaml'),
      ['provider_options:', '  codex:', '    network_access: false'].join('\n'),
      'utf-8',
    );
    process.env.TAKT_PROVIDER_OPTIONS_CODEX_NETWORK_ACCESS = 'true';

    const result = resolveProviderOptionsWithTrace(projectDir);

    expect(result.source).toBe('env');
    expect(result.value).toEqual({
      codex: { networkAccess: true, skills: defaultCodexSkills },
      opencode: { skills: defaultOpenCodeSkills },
      claude: { skills: defaultClaudeSkills },
    });
    expect(result.originResolver('codex.networkAccess')).toBe('env');
    expect(result.originResolver('claude.allowedTools')).toBe('local');
  });

  it('Returns global file origin of global variables', () => {
    writeFileSync(
      globalConfigPath,
      ['language: en', 'provider_options:', '  claude:', '    allowed_tools:', '      - Read'].join('\n'),
      'utf-8',
    );
    invalidateGlobalConfigCache();

    const result = resolveProviderOptionsWithTrace(projectDir);

    expect(result.source).toBe('global');
    expect(result.value).toEqual({
      codex: { skills: defaultCodexSkills },
      opencode: { skills: defaultOpenCodeSkills },
      claude: { allowedTools: ['Read'], skills: defaultClaudeSkills },
    });
    expect(result.originResolver('claude.allowedTools')).toBe('global');
  });

  it('?php $a = $a = $b; $b = $b = $b; $b = $b; $b = $b; $b = $b; $b = $b; $b = $b; $b = $b; $b = $b; $b = $b = $b; $b = $b = $b; $b = $b; $b = $b; $b = $b; $b = $b; $b = $b; $b = $b; $b = $b = $b; $b = $b = $b; $b = $b = $b = $b = $b; $b = $b; $b = $b = $b = $bc; $b = $bc = $b = $b = $b = $b = $b = $b = $b; $b; $b = $bc = $b = $bb = $b = $b = $b = $b = $bbbb; $db; $b; $b; $b; $b; $bbbbbbb', () => {
    writeFileSync(
      globalConfigPath,
      ['language: en', 'provider_options:', '  claude:', '    allowed_tools:', '      - Read'].join('\n'),
      'utf-8',
    );
    invalidateGlobalConfigCache();

    const configDir = getProjectConfigDir(projectDir);
    mkdirSync(configDir, { recursive: true });
    writeFileSync(
      join(configDir, 'config.yaml'),
      ['provider_options:', '  codex:', '    network_access: false'].join('\n'),
      'utf-8',
    );

    const result = resolveProviderOptionsWithTrace(projectDir);

    expect(result.source).toBe('project');
    expect(result.value).toEqual({
      opencode: { skills: defaultOpenCodeSkills },
      claude: { allowedTools: ['Read'], skills: defaultClaudeSkills },
      codex: { networkAccess: false, skills: defaultCodexSkills },
    });
    expect(result.originResolver('claude.allowedTools')).toBe('global');
    expect(result.originResolver('codex.networkAccess')).toBe('local');
  });

  it('Solves the index file with global/ development/ env priority and trace', () => {
    writeFileSync(
      globalConfigPath,
      [
        'language: en',
        'provider_options:',
        '  codex:',
        '    config_profile: global-review',
        '    permission_control: codex',
      ].join('\n'),
      'utf-8',
    );
    invalidateGlobalConfigCache();

    const configDir = getProjectConfigDir(projectDir);
    mkdirSync(configDir, { recursive: true });
    writeFileSync(
      join(configDir, 'config.yaml'),
      ['provider_options:', '  codex:', '    config_profile: project-review'].join('\n'),
      'utf-8',
    );
    process.env.TAKT_PROVIDER_OPTIONS_CODEX_CONFIG_PROFILE = 'env-review';

    const result = resolveProviderOptionsWithTrace(projectDir);

    expect(result.value?.codex).toMatchObject({ configProfile: 'env-review' });
    expect(result.originResolver('codex.configProfile')).toBe('env');
    expect(result.source).toBe('env');
  });

  it('Index reads permission base with global/ project/ env priority and trace', () => {
    writeFileSync(
      globalConfigPath,
      [
        'language: en',
        'provider_options:',
        '  codex:',
        '    permission_control: codex',
        '    readonly_permission_base: global-base',
      ].join('\n'),
      'utf-8',
    );
    invalidateGlobalConfigCache();

    const configDir = getProjectConfigDir(projectDir);
    mkdirSync(configDir, { recursive: true });
    writeFileSync(
      join(configDir, 'config.yaml'),
      ['provider_options:', '  codex:', '    readonly_permission_base: project-base'].join('\n'),
      'utf-8',
    );

    const localResult = resolveProviderOptionsWithTrace(projectDir);
    expect(localResult.value?.codex).toMatchObject({
      permissionControl: 'codex',
      readonlyPermissionBase: 'project-base',
    });
    expect(localResult.originResolver('codex.readonlyPermissionBase')).toBe('local');
    expect(resolveNonWorkflowProviderOptions(projectDir, undefined, undefined, 'codex')).toMatchObject({
      codex: { permissionControl: 'codex', readonlyPermissionBase: 'project-base' },
    });

    process.env.TAKT_PROVIDER_OPTIONS_CODEX_READONLY_PERMISSION_BASE = 'env-base';
    invalidateGlobalConfigCache();

    const envResult = resolveProviderOptionsWithTrace(projectDir);

    expect(envResult.value?.codex).toMatchObject({ readonlyPermissionBase: 'env-base' });
    expect(envResult.originResolver('codex.readonlyPermissionBase')).toBe('env');
  });

  it('Index read only permission base and permission_control: reject as error setting a taakt', () => {
    const configDir = getProjectConfigDir(projectDir);
    mkdirSync(configDir, { recursive: true });
    writeFileSync(
      join(configDir, 'config.yaml'),
      [
        'provider_options:',
        '  codex:',
        '    permission_control: takt',
        '    readonly_permission_base: takt-review-p2',
      ].join('\n'),
      'utf-8',
    );
    invalidateAllResolvedConfigCache();

    expect(() => resolveNonWorkflowProviderOptions(projectDir, undefined, undefined, 'codex'))
      .toThrow(/readonly_permission_base.*permission_control/);
  });

  it('It’s also possible to solve the egret key with a trace', () => {
    writeFileSync(
      globalConfigPath,
      [
        'language: en',
        'provider_options:',
        '  codex:',
        '    reasoning_effort: medium',
      ].join('\n'),
      'utf-8',
    );
    invalidateGlobalConfigCache();

    const configDir = getProjectConfigDir(projectDir);
    mkdirSync(configDir, { recursive: true });
    writeFileSync(
      join(configDir, 'config.yaml'),
      [
        'provider_options:',
        '  claude:',
        '    effort: high',
      ].join('\n'),
      'utf-8',
    );

    const result = resolveProviderOptionsWithTrace(projectDir);

    expect(result.value).toEqual({
      codex: { reasoningEffort: 'medium', skills: defaultCodexSkills },
      opencode: { skills: defaultOpenCodeSkills },
      claude: { effort: 'high', skills: defaultClaudeSkills },
    });
    expect(result.originResolver('codex.reasoningEffort')).toBe('global');
    expect(result.originResolver('claude.effort')).toBe('local');
  });

  it('Returns resource=env', () => {
    const configDir = getProjectConfigDir(projectDir);
    mkdirSync(configDir, { recursive: true });
    writeFileSync(
      join(configDir, 'config.yaml'),
      [
        'provider_options:',
        '  codex:',
        '    reasoning_effort: low',
        '  claude:',
        '    effort: low',
      ].join('\n'),
      'utf-8',
    );
    process.env.TAKT_PROVIDER_OPTIONS_CODEX_REASONING_EFFORT = 'high';
    process.env.TAKT_PROVIDER_OPTIONS_CLAUDE_EFFORT = 'max';

    const result = resolveProviderOptionsWithTrace(projectDir);

    expect(result.source).toBe('env');
    expect(result.value).toEqual({
      codex: { reasoningEffort: 'high', skills: defaultCodexSkills },
      opencode: { skills: defaultOpenCodeSkills },
      claude: { effort: 'max', skills: defaultClaudeSkills },
    });
    expect(result.originResolver('codex.reasoningEffort')).toBe('env');
    expect(result.originResolver('claude.effort')).toBe('env');
  });

  it('Opencode. variant env override as source=env', () => {
    const configDir = getProjectConfigDir(projectDir);
    mkdirSync(configDir, { recursive: true });
    writeFileSync(
      join(configDir, 'config.yaml'),
      [
        'provider_options:',
        '  opencode:',
        '    network_access: true',
        '    variant: low',
      ].join('\n'),
      'utf-8',
    );
    process.env.TAKT_PROVIDER_OPTIONS_OPENCODE_VARIANT = 'high';

    const result = resolveProviderOptionsWithTrace(projectDir);

    expect(result.source).toBe('env');
    expect(result.value).toEqual({
      codex: { skills: defaultCodexSkills },
      claude: { skills: defaultClaudeSkills },
      opencode: {
        skills: defaultOpenCodeSkills,
        networkAccess: true,
        variant: 'high',
      },
    });
    expect(result.originResolver('opencode.networkAccess')).toBe('local');
    expect(result.originResolver('opencode.variant')).toBe('env');
  });

  it('Returns codex. reasoning_effort env overridide in the trace-config practical path', () => {
    const configDir = getProjectConfigDir(projectDir);
    mkdirSync(configDir, { recursive: true });
    writeFileSync(
      join(configDir, 'config.yaml'),
      ['provider_options:', '  codex:', '    reasoning_effort: low'].join('\n'),
      'utf-8',
    );
    process.env.TAKT_PROVIDER_OPTIONS_CODEX_REASONING_EFFORT = 'high';

    const result = resolveProviderOptionsWithTrace(projectDir);

    expect(result.source).toBe('env');
    expect(result.value).toEqual({
      codex: { reasoningEffort: 'high', skills: defaultCodexSkills },
      opencode: { skills: defaultOpenCodeSkills },
      claude: { skills: defaultClaudeSkills },
    });
    expect(result.originResolver('codex.reasoningEffort')).toBe('env');
  });

  it('Returns claude. exfort env override in trace-config practical path', () => {
    const configDir = getProjectConfigDir(projectDir);
    mkdirSync(configDir, { recursive: true });
    writeFileSync(
      join(configDir, 'config.yaml'),
      ['provider_options:', '  claude:', '    effort: low'].join('\n'),
      'utf-8',
    );
    process.env.TAKT_PROVIDER_OPTIONS_CLAUDE_EFFORT = 'max';

    const result = resolveProviderOptionsWithTrace(projectDir);

    expect(result.source).toBe('env');
    expect(result.value).toEqual({
      codex: { skills: defaultCodexSkills },
      opencode: { skills: defaultOpenCodeSkills },
      claude: { effort: 'max', skills: defaultClaudeSkills },
    });
    expect(result.originResolver('claude.effort')).toBe('env');
  });

  it('deepseekHarness.reasoningEffort  env override  traced-config In real routes', () => {
    const configDir = getProjectConfigDir(projectDir);
    mkdirSync(configDir, { recursive: true });
    writeFileSync(join(configDir, 'config.yaml'), 'provider: deepseek-harness\n', 'utf-8');
    process.env.TAKT_PROVIDER_OPTIONS_DEEPSEEK_HARNESS_REASONING_EFFORT = 'max';

    const result = resolveProviderOptionsWithTrace(projectDir);

    expect(result.source).toBe('env');
    expect(result.value?.deepseekHarness).toEqual({ reasoningEffort: 'max' });
    expect(result.originResolver('deepseekHarness.reasoningEffort')).toBe('env');
  });

  it.each([undefined, 'max'])('rejects root JSON DeepSeek effort with dedicated override %s', (leafEffort) => {
    process.env.TAKT_PROVIDER_OPTIONS = JSON.stringify({
      deepseek_harness: { reasoning_effort: 'high' },
    });
    if (leafEffort !== undefined) {
      process.env.TAKT_PROVIDER_OPTIONS_DEEPSEEK_HARNESS_REASONING_EFFORT = leafEffort;
    }

    expect(() => resolveProviderOptionsWithTrace(projectDir)).toThrow(/reasoning_effort.*runtime profile/iu);
  });

  it('keeps dedicated DeepSeek env provenance alongside unrelated root JSON options', () => {
    process.env.TAKT_PROVIDER_OPTIONS = JSON.stringify({ codex: { reasoning_effort: 'low' } });
    process.env.TAKT_PROVIDER_OPTIONS_DEEPSEEK_HARNESS_REASONING_EFFORT = 'max';

    const result = resolveProviderOptionsWithTrace(projectDir);

    expect(result.value).toMatchObject({
      codex: { reasoningEffort: 'low' }, deepseekHarness: { reasoningEffort: 'max' },
    });
    expect(result.originResolver('deepseekHarness.reasoningEffort')).toBe('env');
  });

  it('rejects an unsupported DeepSeek reasoning effort from the env override', () => {
    process.env.TAKT_PROVIDER_OPTIONS_DEEPSEEK_HARNESS_REASONING_EFFORT = 'medium';

    expect(() => resolveProviderOptionsWithTrace(projectDir)).toThrow(/reasoning_effort|medium/iu);
  });

  it('Example 1. swf_start () example', () => {
    const configDir = getProjectConfigDir(projectDir);
    mkdirSync(configDir, { recursive: true });
    writeFileSync(
      join(configDir, 'config.yaml'),
      [
        'provider_options:',
        '  codex:',
        '    network_access: false',
        '  claude:',
        '    allowed_tools:',
        '      - Read',
      ].join('\n'),
      'utf-8',
    );
    process.env.TAKT_PROVIDER_OPTIONS = JSON.stringify({
      claude: {
        allowed_tools: ['Bash'],
      },
    });

    const result = resolveProviderOptionsWithTrace(projectDir);

    expect(result.source).toBe('env');
    expect(result.value).toEqual({
      codex: { skills: defaultCodexSkills },
      opencode: { skills: defaultOpenCodeSkills },
      claude: { allowedTools: ['Bash'], skills: defaultClaudeSkills },
    });
    expect(result.originResolver('claude.allowedTools')).toBe('env');
    expect(result.originResolver('codex.networkAccess')).toBe('env');
  });

  it.each([true, false])('global  Codex permission control  project  network_access=%s  trace We’ll work it out together', (networkAccess) => {
    writeFileSync(
      globalConfigPath,
      [
        'language: en',
        'provider_options:',
        '  codex:',
        '    permission_control: codex',
      ].join('\n'),
      'utf-8',
    );
    invalidateGlobalConfigCache();

    const configDir = getProjectConfigDir(projectDir);
    mkdirSync(configDir, { recursive: true });
    writeFileSync(
      join(configDir, 'config.yaml'),
      ['provider_options:', '  codex:', `    network_access: ${networkAccess}`].join('\n'),
      'utf-8',
    );

    const result = resolveProviderOptionsWithTrace(projectDir);
    if (result.value === undefined) {
      throw new Error('Expected provider options to resolve');
    }

    expect(result.value.codex).toMatchObject({
      permissionControl: 'codex',
      networkAccess,
    });
    expect(result.originResolver('codex.permissionControl')).toBe('global');
    expect(result.originResolver('codex.networkAccess')).toBe('local');
  });

  it('Keep unspecified value for the only one specified Index Kill scope', () => {
    process.env.TAKT_PROVIDER_OPTIONS = JSON.stringify({
      codex: { skills: { repo: true } },
    });

    const resolved = resolveProviderOptionsWithTrace(projectDir);
    const effective = resolveEffectiveProviderOptions(
      resolved.source,
      resolved.originResolver,
      resolved.value,
      { codex: { skills: { user: true } } },
    );

    expect(resolved.originResolver('codex.skills.repo')).toBe('env');
    expect(resolved.originResolver('codex.skills.user')).toBe('default');
    expect(effective?.codex?.skills).toEqual({ repo: true, user: true });
  });

  it('Sets the base_url’s clear value for global conf to be above the procedure env crash', () => {
    writeFileSync(
      globalConfigPath,
      [
        'language: en',
        'provider_options:',
        '  codex:',
        '    base_url: http://global.example.test/v1',
        '  claude:',
        '    base_url: http://global.example.test',
        '  deepseek_harness:',
        '    base_url: http://global.example.test/deepseek',
      ].join('\n'),
      'utf-8',
    );
    invalidateGlobalConfigCache();

    const configDir = getProjectConfigDir(projectDir);
    mkdirSync(configDir, { recursive: true });
    writeFileSync(
      join(configDir, 'config.yaml'),
      ['provider_options:', '  codex:', '    network_access: false'].join('\n'),
      'utf-8',
    );
    process.env.TAKT_PROVIDER_OPTIONS_CODEX_BASE_URL = 'http://env.example.test/v1';
    process.env.TAKT_PROVIDER_OPTIONS_CLAUDE_BASE_URL = 'http://env.example.test';
    process.env.TAKT_PROVIDER_OPTIONS_DEEPSEEK_HARNESS_BASE_URL = 'http://env.example.test/deepseek';

    const result = resolveProviderOptionsWithTrace(projectDir);

    expect(result.value).toEqual({
      codex: {
        baseUrl: 'http://global.example.test/v1',
        networkAccess: false,
        skills: defaultCodexSkills,
      },
      opencode: { skills: defaultOpenCodeSkills },
      claude: { baseUrl: 'http://global.example.test', skills: defaultClaudeSkills },
      deepseekHarness: {
        baseUrl: 'http://global.example.test/deepseek',
      },
    });
    expect(result.originResolver('codex.baseUrl')).toBe('global');
    expect(result.originResolver('claude.baseUrl')).toBe('global');
    expect(result.originResolver('deepseekHarness.baseUrl')).toBe('global');
    expect(result.originResolver('codex.networkAccess')).toBe('local');
  });

  // The name of the public environment variable → The capture mode string.
  // I'm going to test the boundaries leading up to the effective value resolution.
  it('kiro. mode env is preferred to step’s competition value and reaches its valid value', () => {
    const configDir = getProjectConfigDir(projectDir);
    mkdirSync(configDir, { recursive: true });
    writeFileSync(
      join(configDir, 'config.yaml'),
      [
        'provider_options:',
        '  kiro:',
        '    mode: default',
      ].join('\n'),
      'utf-8',
    );
    process.env.TAKT_PROVIDER_OPTIONS_KIRO_MODE = 'spec';

    const resolved = resolveProviderOptionsWithTrace(projectDir);
    const effective = resolveEffectiveProviderOptions(
      resolved.source,
      resolved.originResolver,
      resolved.value,
      { kiro: { mode: 'default' } },
    );

    expect(resolved.originResolver('kiro.mode')).toBe('env');
    expect(effective?.kiro?.mode).toBe('spec');
  });

});
