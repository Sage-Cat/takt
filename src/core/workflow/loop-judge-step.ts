import type { InternalAgentSeats } from '../models/config-types.js';
import type { ProviderType } from '../../shared/types/provider.js';
import type { StepProviderOptions } from '../models/workflow-types.js';
import type { PermissionMode } from '../models/types.js';
import { internalAgentSeatOverride } from './internal-agent-seat.js';

/**
 * Use a fixed routing key for the loop judge. The persona display name remains available for presentation and session keys.
 */
export const LOOP_JUDGE_ROUTING_KEY = 'loop-judge';

const LOOP_JUDGE_STEP_PREFIX = '_loop_judge_';

/** Use the same synthetic judge step name for validation and execution so step-based routing agrees. */
export function loopJudgeStepName(cycle: readonly string[]): string {
  return `${LOOP_JUDGE_STEP_PREFIX}${cycle.join('_')}`;
}

export function isLoopJudgeStepName(name: string): boolean {
  return name.startsWith(LOOP_JUDGE_STEP_PREFIX);
}

/**
 * Provider and model fields for the synthetic judge step.
 * Provider options depend on the resolved provider. The engine stores options
 * from the runtime seat separately in internalProviderOptions.
 */
export interface LoopJudgeProviderFields {
  provider?: ProviderType;
  providerSpecified?: true;
  model?: string;
  modelSpecified?: boolean;
  internalProviderOptions?: StepProviderOptions;
  internalPermissionMode?: PermissionMode;
}

/**
 * Resolve the provider and model fields shared by validation and execution.
 * Apply the runtime.yaml loop-judge seat as an explicit step assignment when
 * present. Otherwise, use normal judge resolution with the triggering step as fallback.
 */
export function loopJudgeProviderFields(
  seats: InternalAgentSeats | undefined,
): LoopJudgeProviderFields {
  const seat = internalAgentSeatOverride(seats?.loopJudge);
  if (seat !== undefined) {
    return {
      provider: seat.provider,
      providerSpecified: true,
      ...(seat.model === undefined ? {} : { model: seat.model }),
      modelSpecified: true,
      ...(seat.internalProviderOptions === undefined
        ? {}
        : { internalProviderOptions: seat.internalProviderOptions }),
      ...(seat.internalPermissionMode === undefined
        ? {}
        : { internalPermissionMode: seat.internalPermissionMode }),
    };
  }
  return {};
}
