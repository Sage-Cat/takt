/**
 * Tests for vcs_provider field in ProjectConfigSchema.
 *
 * Validates that the schema correctly accepts 'github' and 'gitlab',
 * rejects invalid values, and treats the field as optional.
 */

import { describe, it, expect } from 'vitest';
import { ProjectConfigSchema } from '../core/models/index.js';

describe('ProjectConfigSchema vcs_provider', () => {
  it('vcs_provider: accept ”gestub”', () => {
    // Given
    const config = { vcs_provider: 'github' };

    // When
    const result = ProjectConfigSchema.safeParse(config);

    // Then
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.vcs_provider).toBe('github');
    }
  });

  it('vcs_provider: accept ”guitab”', () => {
    // Given
    const config = { vcs_provider: 'gitlab' };

    // When
    const result = ProjectConfigSchema.safeParse(config);

    // Then
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.vcs_provider).toBe('gitlab');
    }
  });

  it('If vcs_provider is not specified, it can be omitted', () => {
    // Given
    const config = {};

    // When
    const result = ProjectConfigSchema.safeParse(config);

    // Then
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.vcs_provider).toBeUndefined();
    }
  });

  it('Reject invalid vcs_provider values', () => {
    // Given
    const config = { vcs_provider: 'bitbucket' };

    // When
    const result = ProjectConfigSchema.safeParse(config);

    // Then
    expect(result.success).toBe(false);
  });

  it('Reject empty characters to vcs_provider', () => {
    // Given
    const config = { vcs_provider: '' };

    // When
    const result = ProjectConfigSchema.safeParse(config);

    // Then
    expect(result.success).toBe(false);
  });

  it('?strlict () rejects an unknown field ?vcs_administor typo detection)', () => {
    // Given
    const config = { vcs_provder: 'github' };

    // When
    const result = ProjectConfigSchema.safeParse(config);

    // Then
    expect(result.success).toBe(false);
  });
});
