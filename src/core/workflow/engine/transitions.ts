/**
 * Workflow state transition logic
 *
 * Handles determining the next step based on rules-based routing.
 */

import type {
  WorkflowStep,
} from '../../models/types.js';

export interface WorkflowRuleTransition {
  nextStep?: string;
  returnValue?: string;
  requiresUserInput?: boolean;
  commandGates: 'required' | 'skip';
}

export function determineRuleTransition(
  step: WorkflowStep,
  ruleIndex: number,
): WorkflowRuleTransition | null {
  const rule = step.rules?.[ruleIndex];
  if (!rule) {
    return null;
  }

  return {
    ...(rule.next !== undefined ? { nextStep: rule.next } : {}),
    ...(rule.returnValue !== undefined ? { returnValue: rule.returnValue } : {}),
    ...(rule.requiresUserInput === true ? { requiresUserInput: true } : {}),
    commandGates: rule.commandGates ?? 'required',
  };
}

/**
 * Determine next step using rules-based detection.
 * Returns the next step name from the matched rule, or null if no rule matched.
 */
export function determineNextStepByRules(
  step: WorkflowStep,
  ruleIndex: number,
): string | null {
  const transition = determineRuleTransition(step, ruleIndex);
  if (!transition) {
    return null;
  }
  return transition.nextStep ?? null;
}

/**
 * Extract user-facing prompt from blocked response.
 * Recognize headings such as “Required information,” “Question,” and “Reason.”
 */
export function extractBlockedPrompt(content: string): string {
  // Try to extract specific question/info needed
  const patterns = [
    /(?:Required information|Information needed)[:\uff1a]\s*(.+?)(?:\n|$)/i,
    /Question[:\uff1a]\s*(.+?)(?:\n|$)/i,
    /Reason[:\uff1a]\s*(.+?)(?:\n|$)/i,
    /Confirmation[:\uff1a]\s*(.+?)(?:\n|$)/i,
    /\u5fc5\u8981\u306a\u60c5\u5831[:\uff1a]\s*(.+?)(?:\n|$)/i,
    /\u8cea\u554f[:\uff1a]\s*(.+?)(?:\n|$)/i,
    /\u7406\u7531[:\uff1a]\s*(.+?)(?:\n|$)/i,
    /\u78ba\u8a8d[:\uff1a]\s*(.+?)(?:\n|$)/i,
  ];

  for (const pattern of patterns) {
    const match = content.match(pattern);
    if (match?.[1]) {
      return match[1].trim();
    }
  }

  // Return the full content if no specific pattern found
  return content;
}
