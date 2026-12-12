import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { loadAllWorkflowsWithSourcesFromDirs } from '../infra/config/loaders/workflowDiscovery.js';
import { assertAllowedPersonaPath } from '../infra/config/loaders/workflowPersonaPathPolicy.js';

describe('workflowDiscovery', () => {
  it('allows shipped personas outside an isolated artifact', () => {
    const isolatedRoot = mkdtempSync(join(tmpdir(), 'takt-workflow-discovery-artifact-'));
    try {
      const personaPath = join(process.cwd(), 'builtins', 'en', 'facets', 'personas', 'coder.md');
      expect(() => assertAllowedPersonaPath(personaPath, { lang: 'en' })).not.toThrow();
      expect(() => assertAllowedPersonaPath(personaPath, {
        lang: 'en',
        resourceRoot: isolatedRoot,
      })).toThrow('Persona prompt file path is not allowed');
    } finally {
      rmSync(isolatedRoot, { recursive: true, force: true });
    }
  });

  it('loads the shipped workflows through the normalized rule schema', () => {
    const onWarning = vi.fn();
    const workflows = loadAllWorkflowsWithSourcesFromDirs(
      process.cwd(),
      [{ dir: join(process.cwd(), 'builtins', 'en', 'workflows'), source: 'builtin' }],
      { onWarning },
      undefined,
      true,
    );
    expect(onWarning).not.toHaveBeenCalled();
    expect(workflows.size).toBeGreaterThan(0);
  });

  it('Don’t skip the bibliable workflow directly below the repo', () => {
    const onWarning = vi.fn();
    const workflows = loadAllWorkflowsWithSourcesFromDirs(
      process.cwd(),
      [{
        dir: join(process.cwd(), 'builtins', 'en', 'workflows'),
        source: 'builtin',
      }],
      { onWarning },
    );

    expect(onWarning.mock.calls).toEqual([]);
    expect(workflows.has('auto-improvement-loop')).toBe(true);
  });

  it('Do not use YAML as workflow in profile-options directories', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'takt-workflow-discovery-'));
    try {
      mkdirSync(join(tempDir, 'provider-options'));
      writeFileSync(join(tempDir, 'provider-options', 'review-readonly.yaml'), [
        'name: review-readonly',
        'steps:',
        '  - name: review',
        '    instruction: "{task}"',
      ].join('\n'));
      writeFileSync(join(tempDir, 'sample.yaml'), [
        'name: sample',
        'steps:',
        '  - name: plan',
        '    instruction: "{task}"',
      ].join('\n'));

      const workflows = loadAllWorkflowsWithSourcesFromDirs(
        process.cwd(),
        [{ dir: tempDir, source: 'project' }],
      );

      expect(workflows.has('sample')).toBe(true);
      expect(workflows.has('provider-options/review-readonly')).toBe(false);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
