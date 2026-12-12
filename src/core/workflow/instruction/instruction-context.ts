/**
 * Instruction context types and edit rule generation
 *
 * Defines the context structures used by instruction builders.
 */

import type {
  AgentResponse,
  FallbackContext,
  Language,
  WorkflowMaxSteps,
  WorkflowState,
  ResolvedFacetContent,
  WorkflowWideRule,
} from '../../models/types.js';
import { loadTemplate } from '../../../shared/prompts/index.js';
import type { PullRequestContext } from '../pr-context.js';
import type { TaskReviewScope } from '../review-scope.js';
import type { CompanionReviewMode } from '../../models/companion-types.js';
import type { DeclaredReportInputs } from './prepared-instruction.js';

/**
 * Context for building instruction from template.
 */
export interface InstructionContext {
  workflowAssignment?: import('../workflow-prompt-context.js').WorkflowAssignment;
  /** The main task/prompt */
  task: string;
  goalSpecificationPaths?: readonly string[];
  /** Current iteration number (workflow-wide turn count) */
  iteration: number;
  /** Maximum steps allowed */
  maxSteps: WorkflowMaxSteps;
  /** Current step's iteration number (how many times this step has been executed) */
  stepIteration: number;
  /** Working directory (agent work dir, may be a clone) */
  cwd: string;
  /** Project root directory (where .takt/ lives). */
  projectCwd: string;
  /** User inputs accumulated during workflow */
  userInputs: string[];
  /** Previous step output if available */
  previousOutput?: AgentResponse;
  /** Source path for previous response snapshot */
  previousResponseSourcePath?: string;
  /** Fallback context to inject once after provider switching */
  fallbackContext?: FallbackContext;
  /** Preprocessed previous response text for template placeholder replacement */
  previousResponseText?: string;
  /** Report directory path */
  reportDir?: string;
  /**
   * The engine supplies the run report root so child workflows can fall back to parent reports for read-only lookups.
   */
  reportsRootDir?: string;
  /** Consumer key used to look up the original run in the resume snapshot. */
  resumeReportConsumerKey?: string;
  /**
   * Skip report existence checks for previews without an actual run. Checks are enabled by default.
   */
  validateReportReferences?: boolean;
  /** Language for metadata rendering. Defaults to 'en'. */
  language?: Language;
  /** Whether interactive-only rules are enabled */
  interactive?: boolean;
  /** Retry note explaining why task is being retried */
  retryNote?: string;
  /** Structured PR context resolved at the execution boundary. */
  prContext?: PullRequestContext;
  /**
   * Engine-computed changed file set for this task, resolved at the execution
   * boundary and rendered by the `{review_scope}` placeholder.
   */
  reviewScope?: TaskReviewScope;
  machineCheckEvidence?: readonly import('../../models/machine-check-types.js').MachineCheckEvidence[];
  machineCheckEntrySequence?: number;
  machineCheckDisplayId?: (uses: string) => string;
  machineCheckReview?: import('../machine-checks/review-results.js').MachineCheckReviewResults;
  /** Resolved policy content strings for injection into instruction */
  policyContents?: readonly ResolvedFacetContent[];
  /** Source path for policy snapshot */
  policySourcePath?: string;
  /** Resolved knowledge content strings for injection into instruction */
  knowledgeContents?: readonly ResolvedFacetContent[];
  /** Source path for knowledge snapshot */
  knowledgeSourcePath?: string;
  /** Workflow state for context/structured/effect interpolation */
  workflowState?: WorkflowState;
  /** Resolved workflow-wide rules for Phase 1 only. */
  workflowRules?: readonly WorkflowWideRule[];
  /** Scalar context inherited through workflow_call boundaries. */
  workflowCallVars?: Readonly<Record<string, string | number | boolean>>;
  /** Verified report bodies supplied by declared logical producers. */
  declaredReportInputs?: readonly DeclaredReportInputs[];
  /** Local reports whose latest generation attempt did not write a body. */
  unavailableLocalReports?: readonly string[];
  /** Check the exact file selected by current, resume, or ancestor lookup. */
  isUnavailableReportPath?: (path: string) => boolean;
  companion?: {
    mailboxDirectory: string;
    reviewMode: CompanionReviewMode;
  };
}

/**
 * Build the edit rule string for the execution context section.
 *
 * Returns a localized string describing the edit permission for this step.
 * Returns empty string when edit is undefined (no explicit permission).
 */
export function buildEditRule(edit: boolean | undefined, _language: Language): string {
  if (edit === true) {
    return '**Editing is ENABLED for this step.** You may create, modify, and delete files as needed to fulfill the user\'s request.';
  }
  if (edit === false) {
    return '**Editing is DISABLED for this step.** Do NOT create, modify, or delete any project source files. You may only read and search code. Report output will be handled automatically in a later phase.';
  }
  return '';
}

type GitRulePhase = 'phase1' | 'phase2';

/**
 * Git restrictions come from src/shared/prompts/en/parts/git_rules.md.
 *
 * Phase 1 also rejects findings based solely on the index. When TAKT manages
 * commits, it stages files only after the workflow succeeds. A review finding
 * that blocks success because a file has yet to be staged cannot resolve.
 *
 * Git can still provide evidence of real problems such as unintended deletions
 * or incorrect ignore rules.
 */
export function buildGitRules(
  allowGitCommit: boolean | undefined,
  language: Language,
  phase: GitRulePhase,
): string {
  if (allowGitCommit === true) {
    return '';
  }
  return loadTemplate('parts/git_rules', language, { isPhase1: phase === 'phase1' }).trimEnd();
}
