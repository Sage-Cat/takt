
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
  /** Limits of time that no provider event arrives (ms).Default 60 Min. */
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
 * OpenCode Runner Configuration.
 * It's not going to work. It's not going to work.
 * It's just a series of constants.
 * Send-closed strict detection of classified transactions
 * +reaction is always valid.
 * Use only if you want to add it clearly as an extension.
 */
export interface OpenCodeGuardOptions {
  /** standard(Default= All guards are valid.minimal = Only the heuristic detection is disabled. */
  profile?: OpenCodeGuardProfile;
  /** Pre-surpassed model profile against solved model strings. */
  modelProfiles?: Record<string, OpenCodeGuardProfile>;
  /** The limit of time when the provider event is not reached. */
  callTimeoutMs?: number;
  /** The maximum number of structural events. */
  eventLimit?: number;
  /** Maximum visible text cumulative bytes. Default 1MiB. */
  textByteLimit?: number;
  /** reasoning Maximum byte. Default 4MiB. */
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
  /** Claude Pass to permissions.deny Regulations. */
  deny?: string[];
  /** When true, take in a rule starting with Rind from ~/.clude/ sets. json's permissions. homey. * */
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
  /** Old setting.guards.callTimeoutMs If not specified, it is used as a response limit. */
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
