import type { InternalAgentSeats, ProviderRoutingEntry } from '../models/config-types.js';
import type { StepProviderOptions } from '../models/workflow-types.js';
import type { ProviderType } from '../../shared/types/provider.js';
import type { PermissionMode } from '../models/types.js';

export type { InternalAgentSeats };

/**
 * Apply a runtime.yaml internal_agents seat to a synthetic step.
 * The provider and model flags mark the assignment as explicit at the step
 * layer. Explicit CLI or environment overrides still take precedence.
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
 * Return an override only when the seat resolves to a provider. Otherwise,
 * the caller uses normal resolution. Mark the model as explicit even when
 * absent so a lower-priority rule cannot pair the provider with an incompatible model.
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
