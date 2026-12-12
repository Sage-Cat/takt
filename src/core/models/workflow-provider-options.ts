
export interface McpStdioServerConfig {
  type?: 'stdio';
  command: string;
  args?: string[];
  env?: Record<string, string>;
}

export interface McpSseServerConfig {
  type: 'sse';
  url: string;
  headers?: Record<string, string>;
}

export interface McpHttpServerConfig {
  type: 'http';
  url: string;
  headers?: Record<string, string>;
}

export type McpServerConfig = McpStdioServerConfig | McpSseServerConfig | McpHttpServerConfig;

export interface ProviderGuardOptions {
  /** Maximum interval without receiving a provider event, in milliseconds. Defaults to 60 minutes. */
  callTimeoutMs?: number;
}

export type ContextWindowSetting = 'auto' | number | {
  initial: number;
  auto_expand?: boolean;
};

export interface CodexProviderOptions {
  /** Resolved runtime profile setting; not part of provider_options YAML. */
  contextWindow?: ContextWindowSetting;
  baseUrl?: string;
  networkAccess?: boolean;
  permissionControl?: CodexPermissionControl;
  configProfile?: string;
  readonlyPermissionBase?: string;
  reasoningEffort?: CodexReasoningEffort;
  fastMode?: boolean;
  guards?: ProviderGuardOptions;
  skills?: {
    repo?: boolean;
    user?: boolean;
  };
}

export type CodexPermissionControl = 'takt' | 'codex';

export function assertCodexPermissionControlOptions(
  options: CodexProviderOptions | undefined,
): void {
  if (options?.configProfile !== undefined && options.permissionControl !== 'codex') {
    throw new Error(
      'Configuration error: provider_options.codex.config_profile requires permission_control: codex.',
    );
  }
  if (options?.readonlyPermissionBase !== undefined && options.permissionControl !== 'codex') {
    throw new Error(
      'Configuration error: provider_options.codex.readonly_permission_base requires permission_control: codex.',
    );
  }
}

export const OPENCODE_GUARD_PROFILES = ['standard', 'minimal'] as const;
export type OpenCodeGuardProfile = (typeof OPENCODE_GUARD_PROFILES)[number];

/**
 * OpenCode execution guard settings.
 * The profile only switches off heuristic detection of repeated errors, bursts,
 * cycle budgets, and identical consecutive events. The response deadline, resource limits,
 * fail-closed redaction, and strict edit-conflict, unavailable-tool, and invalid-tool detection
 * remain active in minimal mode. Enable the idle watchdog only as an explicit extension
 * of an authenticated transport.
 */
export interface OpenCodeGuardOptions {
  /** standard enables all guards by default. minimal disables only heuristic detection. */
  profile?: OpenCodeGuardProfile;
  /** Match the resolved model string against the first applicable wildcard profile. */
  modelProfiles?: Record<string, OpenCodeGuardProfile>;
  /** Maximum interval without a provider event. Accepts integers from 60,000 through 86,400,000 ms. Default 3,600,000. */
  callTimeoutMs?: number;
  /** Maximum number of structured events. Default 500,000. */
  eventLimit?: number;
  /** Maximum cumulative visible text, in bytes. Default 1 MiB. */
  textByteLimit?: number;
  /** Maximum cumulative reasoning text, in bytes. Default 4 MiB. */
  reasoningByteLimit?: number;
}

export interface OpenCodeProviderOptions {
  /** Resolved runtime profile setting; not part of provider_options YAML. */
  contextWindow?: ContextWindowSetting;
  networkAccess?: boolean;
  skills?: { enabled?: boolean };
  variant?: string;
  allowedTools?: string[];
  readonlyDirectories?: string[];
  guards?: OpenCodeGuardOptions;
}

export const RUNTIME_PREPARE_PRESETS = ['gradle', 'node'] as const;
export type RuntimePreparePreset = (typeof RUNTIME_PREPARE_PRESETS)[number];
export type CodexReasoningEffort = string;
export type ClaudeEffort = string;
export type CopilotEffort = string;
export type KiroEffort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';
export type KiroMode = 'default' | 'spec';
const RUNTIME_PREPARE_PRESET_SET: ReadonlySet<string> = new Set(RUNTIME_PREPARE_PRESETS);

export function isRuntimePreparePreset(entry: string): entry is RuntimePreparePreset {
  return RUNTIME_PREPARE_PRESET_SET.has(entry);
}

export type RuntimePrepareEntry = RuntimePreparePreset | string;

export interface WorkflowRuntimeConfig {
  prepare?: RuntimePrepareEntry[];
}

export interface ClaudeSandboxSettings {
  allowUnsandboxedCommands?: boolean;
  excludedCommands?: string[];
}

export interface ClaudePermissionsOptions {
  /** Rules to pass to Claude in permissions.deny. */
  deny?: string[];
  /** When true, also load Read( rules from permissions.deny in ~/.claude/settings.json. */
  importUserReadDeny?: boolean;
}

export interface ClaudeSkillOptions {
  enabled?: boolean;
}

export interface ClaudeProviderOptions {
  baseUrl?: string;
  allowedTools?: string[];
  effort?: ClaudeEffort;
  skills?: ClaudeSkillOptions;
  sandbox?: ClaudeSandboxSettings;
  permissions?: ClaudePermissionsOptions;
  guards?: ProviderGuardOptions;
}

export interface ClaudeTerminalProviderOptions {
  backend?: 'tmux';
  guards?: ProviderGuardOptions;
  /** Legacy timeout used when guards.callTimeoutMs is unspecified. */
  timeoutMs?: number;
  keepSession?: boolean;
  transcriptPollIntervalMs?: number;
}

export interface CopilotProviderOptions {
  effort?: CopilotEffort;
  guards?: ProviderGuardOptions;
}

export interface KiroProviderOptions {
  agent?: string;
  effort?: KiroEffort;
  /** kiro-cli `--mode` (V3 agent mode). An `--agent` selection overrides the mode. */
  mode?: KiroMode;
  guards?: ProviderGuardOptions;
}

export interface CursorProviderOptions {
  guards?: ProviderGuardOptions;
}

export interface DevinProviderOptions {
  guards?: ProviderGuardOptions;
}

/** Configuration for the DeepSeek Harness TypeScript SDK. */
export type DeepSeekReasoningEffort = 'off' | 'low' | 'high' | 'max';

export interface DeepSeekHarnessGitPluginOption {
  id: string;
  source: string;
  ref?: string;
  config?: Record<string, unknown>;
}

export interface DeepSeekHarnessNpmPluginOption {
  source: string;
  id?: string;
  config?: Record<string, unknown>;
}

export type DeepSeekHarnessPluginOption = string
  | DeepSeekHarnessGitPluginOption
  | DeepSeekHarnessNpmPluginOption;

export interface DeepSeekHarnessProviderOptions {
  baseUrl?: string;
  maxTokens?: number;
  requestTimeoutMs?: number;
  shutdownTimeoutMs?: number;
  reasoningEffort?: DeepSeekReasoningEffort;
  plugins?: DeepSeekHarnessPluginOption[];
}

/**
 * Pi SDK execution and resource-loading options. Bare npm sources try existing project and user
 * installs before temporary resolution; version-qualified npm and non-npm sources
 * are always temporary and explicit sources are never persisted to Pi settings.
 */
export interface PiProviderOptions {
  guards?: ProviderGuardOptions;
  extensions?: string[];
  thinkingLevel?: string;
  /**
   * How the TAKT runtime prompt is delivered to the Pi SDK.
   *
   * - `append` (default): the prompt is appended after Pi's own system prompt, which keeps Pi's
   *   built-in instructions (documentation pointers, tool guidance, skill catalog) intact.
   * - `replace`: the prompt replaces Pi's built-in system prompt (the previous behavior).
   */
  systemPromptMode?: 'append' | 'replace';
  noExtensions?: boolean;
  noSkills?: boolean;
  noPromptTemplates?: boolean;
  noThemes?: boolean;
  noContextFiles?: boolean;
}

export interface StepProviderOptions {
  codex?: CodexProviderOptions;
  opencode?: OpenCodeProviderOptions;
  claude?: ClaudeProviderOptions;
  claudeTerminal?: ClaudeTerminalProviderOptions;
  cursor?: CursorProviderOptions;
  copilot?: CopilotProviderOptions;
  kiro?: KiroProviderOptions;
  pi?: PiProviderOptions;
  deepseekHarness?: DeepSeekHarnessProviderOptions;
  devin?: DevinProviderOptions;
}

export type WorkflowStepKind = 'agent' | 'system' | 'workflow_call';
