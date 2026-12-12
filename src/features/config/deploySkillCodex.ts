/**
 * takt export-codex — Deploy takt skill files to Codex.
 */

import { deploySkillInternal } from './deploySkillInternal.js';

export async function deploySkillCodex(): Promise<void> {
  await deploySkillInternal({
    headerTitle: 'takt export-codex — Deploy to Codex',
    skillRootDir: '.agents',
    skillResourceDirName: 'skill-codex',
    existingInstallMessage: 'Codex skill is already installed.',
    usageCommand: 'Usage: $takt <workflow-name> <task>',
    usageExample: 'Example: $takt default "Add a smoke test"',
    showReferencesSummary: true,
    includeAgentsDirectory: true,
    showAgentsSummary: true,
  });
}
