/**
 * The regression test for the authorised profile solution.
 *
 * It's a little bit more complicated than that.
 * We're going to go through all of those.
 * I fell down and edit: True step ran without writing tools.
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PROVIDER_PERMISSION_PROFILES,
  mergeGlobalPermissionProfiles,
  resolveStepPermissionMode,
} from '../core/workflow/permission-profile-resolution.js';

describe('resolveStepPermissionMode with partial user profiles', () => {
  it('should keep the default mode for providers the user did not configure when profiles are merged', () => {
    // (test implementation rather than a reconstruction code through the actual merge function used by runner.)
    const merged = mergeGlobalPermissionProfiles({
      claude: { defaultPermissionMode: 'full' },
    });

    const mode = resolveStepPermissionMode({
      stepName: 'implement',
      requiredPermissionMode: undefined,
      provider: 'opencode',
      projectProviderProfiles: undefined,
      globalProviderProfiles: merged,
    });

    expect(mode).toBe(DEFAULT_PROVIDER_PERMISSION_PROFILES.opencode!.defaultPermissionMode);
    expect(mode).not.toBe('readonly');
  });

  it('should fall back to readonly when a provider is missing from an unmerged map (the failure shape)', () => {
    const mode = resolveStepPermissionMode({
      stepName: 'implement',
      requiredPermissionMode: undefined,
      provider: 'opencode',
      projectProviderProfiles: undefined,
      globalProviderProfiles: { claude: { defaultPermissionMode: 'full' } },
    });

    expect(mode).toBe('readonly');
  });

  it('should honor the edit floor when the step requires edit', () => {
    const mode = resolveStepPermissionMode({
      stepName: 'implement',
      requiredPermissionMode: 'edit',
      provider: 'opencode',
      projectProviderProfiles: undefined,
      globalProviderProfiles: { claude: { defaultPermissionMode: 'full' } },
    });

    expect(mode).toBe('edit');
  });
});
