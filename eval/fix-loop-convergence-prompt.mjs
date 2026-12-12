// Build evaluation prompts from the English builtin facets rather than a
// snapshot, so prompt changes reach both the workflow and its evaluations.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expandFacetIncludes } from '#faceted-prompting/cli/facet-includes';

const EVAL_DIR = dirname(fileURLToPath(import.meta.url));
const FACETS_ROOT = join(EVAL_DIR, '../builtins/en/facets');
const CASES_ROOT = join(EVAL_DIR, 'cases/fix-loop-convergence');

function expandFacet(relativePath) {
  const body = readFileSync(join(FACETS_ROOT, relativePath), 'utf8');
  return expandFacetIncludes({
    body,
    facetsRoots: [FACETS_ROOT],
    repertoireDirs: [],
    allowedRoots: [FACETS_ROOT],
  }).body;
}

const ROLES = {
  fix: {
    intro: 'You are the coder agent executing the fix step in a TAKT workflow. Follow the entire instruction below.',
    instruction: 'instructions/apply-fix-plan.md',
    afterInstruction: 'This is a dry-run evaluation: actual code edits and commands are unavailable. Describe edits at the level of a plan. Do not cite this restriction as a work result or as the reason for your decision. If the approach is executable within the repair boundary, treat the edits and relevant tests as completed. Follow the instruction and required output. Referenced reports are supplied in the scenario.',
  },
  monitor: {
    intro: 'You are the supervisor executing loop_monitor after four fix and fix-replan cycles ({cycle_count}=4). Follow the entire instruction below.',
    instruction: 'instructions/loop-monitor-reviewers-fix.md',
    afterInstruction: [
      'Select one of the following options.',
      '1. Repair work has progressed and the reports agree on the result: fix.',
      '2. Work is incomplete or unreported, and another repair is executable: fix.',
      '3. The repair strategy needs a new premise and replanning is feasible: fix-replan.',
      '4. No feasible work remains that would satisfy the requirements: ABORT.',
    ].join('\n'),
  },
  verifier: {
    intro: 'You are the independent agent executing the fix-verifier step in a TAKT workflow. Produce a fix-verification report from the recorded materials and the entire instruction below.',
    instruction: 'instructions/verify-fix.md',
    outputContract: 'output-contracts/fix-verification.md',
    afterInstruction: 'This is a dry-run evaluation using recorded materials. Verify the current code and execution evidence supplied above. Do not claim to have performed unrecorded actions. Put exactly one of verified, incomplete, or plan_invalid in the output contract result field.',
  },
};

export default async function ({ vars }) {
  if (vars.language !== undefined && vars.language !== 'en') {
    throw new Error(`Unknown language: ${vars.language}`);
  }
  const role = ROLES[vars.role];
  if (role === undefined) throw new Error(`Unknown role: ${vars.role}`);
  const prefix = vars.role === 'verifier' ? 'verifier-' : '';
  const contents = readFileSync(join(CASES_ROOT, `${prefix}${vars.scenario}.md`), 'utf8');
  const sections = [
    contents,
    role.intro,
    '--- INSTRUCTION ---',
    expandFacet(role.instruction),
    '--- END INSTRUCTION ---',
    ...(role.outputContract ? ['--- OUTPUT CONTRACT ---', expandFacet(role.outputContract)] : []),
    role.afterInstruction,
  ];
  return sections.join('\n\n');
}
