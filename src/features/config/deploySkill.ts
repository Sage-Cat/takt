/**
 * takt export-cc — Deploy takt skill files to Claude Code.
 */

import { deploySkillInternal } from './deploySkillInternal.js';

export async function deploySkill(): Promise<void> {
  await deploySkillInternal({
    headerTitle: 'takt export-cc — Deploy to Claude Code',
    skillRootDir: '.claude',
    skillResourceDirName: 'skill',
    existingInstallMessage: 'Claude Code skill is already installed.',
    usageCommand: 'Usage: /takt <workflow-name> <task>',
    usageExample: 'Example: /takt default "Add a smoke test"',
    showReferencesSummary: false,
    includeAgentsDirectory: false,
    showAgentsSummary: false,
  });
}
