import type { InternalAgentSeats } from '../models/config-types.js';
import type { ProviderType } from '../../shared/types/provider.js';
import type { StepProviderOptions } from '../models/workflow-types.js';
import type { PermissionMode } from '../models/types.js';
import { internalAgentSeatOverride } from './internal-agent-seat.js';

/**
 * It's a little bit more complicated than that.
 * persona Draw with this key instead of the name`personaDisplayName` is the name of the display used for the session key
 * (It doesn't have a role to play with a router key.)
 */
export const LOOP_JUDGE_ROUTING_KEY = 'loop-judge';

const LOOP_JUDGE_STEP_PREFIX = '_loop_judge_';

/** The name of the judge step that will be created when it is executed. */
export function loopJudgeStepName(cycle: readonly string[]): string {
  return `${LOOP_JUDGE_STEP_PREFIX}${cycle.join('_')}`;
}

export function isLoopJudgeStepName(name: string): boolean {
  return name.startsWith(LOOP_JUDGE_STEP_PREFIX);
}

/**
 * The custom to burn into the judge step.
 *
 * providerOptions not included here.provider Default until providerOptions not to make
 * We're not going to have to do that. We're not going to do that.
 * “The shape is different in the executable step.runtime.yaml  seat options  internalProviderOptions
 * It's not going to be easy.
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
 * Select the profile / model for the judge step.
 *
 * I'm going to use the word "regular" to describe the meaning of the word "regular."
 * If not, the normal solution to the judge step
 * work.
 *
 * Let's see if we can figure out how to do this.
 * The production will converge here in one place.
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
