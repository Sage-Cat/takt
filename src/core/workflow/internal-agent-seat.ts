import type { InternalAgentSeats, ProviderRoutingEntry } from '../models/config-types.js';
import type { StepProviderOptions } from '../models/workflow-types.js';
import type { ProviderType } from '../../shared/types/provider.js';
import type { PermissionMode } from '../models/types.js';

export type { InternalAgentSeats };

/**
 * Runtime. yaml internal_asats set in a synthetic step.
 *
 * `providerSpecified` / `modelSpecified` by making resolveStepProviderModel
 * I'm going to use this as a function of theta one and theta one and theta one.
 * Clear override only stands above,`provider_routing` The following layers will not work.
 */
export interface InternalAgentSeatOverride {
  provider: ProviderType;
  providerSpecified: true;
  model?: string;
  modelSpecified: true;
  internalProviderOptions?: StepProviderOptions;
  internalPermissionMode?: PermissionMode;
}

/**
 * Returns the overwrite only if set has a profiler. ?????????
 * If (provider doesn't know) return undefined, and the call will drop to a fixed solution.
 *
 * The set is always an alternative, and "unspecified =" is the contract for this module.
 *
 * `modelSpecified`  model Stand with or without.provider Just replace model
 * We're not going to do that. We're not going to do that.
 * The subt via runtime. yamml is called "provier" and the subt by "provier" and "model"
 * It's usually a combination of model and model.
 * It's a test or other source for the future.
 */
export function internalAgentSeatOverride(
  seat: ProviderRoutingEntry | undefined,
): InternalAgentSeatOverride | undefined {
  if (seat?.provider === undefined) {
    return undefined;
  }
  return {
    provider: seat.provider,
    providerSpecified: true,
    ...(seat.model === undefined ? {} : { model: seat.model }),
    modelSpecified: true,
    ...(seat.providerOptions === undefined ? {} : { internalProviderOptions: seat.providerOptions }),
    ...(seat.permissionMode === undefined ? {} : { internalPermissionMode: seat.permissionMode }),
  };
}
