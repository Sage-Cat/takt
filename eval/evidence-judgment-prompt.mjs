import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expandFacetIncludes } from '#faceted-prompting/cli/facet-includes';

const builtinsRoot = join(dirname(fileURLToPath(import.meta.url)), '../builtins');
const roleFacets = {
  planner: ['personas/planner.md', 'policies/contract-change.md'],
  implementer: ['personas/coder.md', 'policies/contract-change.md', 'policies/coding.md'],
  adjudicator: ['personas/review-adjudicator.md', 'policies/contract-change.md', 'policies/review-adjudication.md'],
  companion: ['personas/coding-reviewer.md', 'policies/contract-change.md', 'policies/companion-review.md'],
};

// Reduced role-policy evaluation, not a full workflow or a tool-execution test.
export default function buildEvidenceJudgmentPrompt({ vars }) {
  const language = vars.language ?? 'en';
  if (!['en'].includes(language)) throw new Error(`Unknown facet language: ${language}`);
  const facetsRoot = join(builtinsRoot, language, 'facets');
  const paths = Object.hasOwn(roleFacets, vars.role) ? roleFacets[vars.role] : undefined;
  if (!paths) throw new Error(`Unknown judgment role: ${vars.role}`);
  const facets = paths.map(path => expandFacetIncludes({
    body: readFileSync(join(facetsRoot, path), 'utf8'),
    facetsRoots: [facetsRoot],
    repertoireDirs: [],
    allowedRoots: [facetsRoot],
  }).body);
  return [
    ...facets,
    'The following is part of a separate desk evaluation. From all the code and requirements provided, please decide what you need to do next. Do not edit files or execute commands.',
    vars.task,
    'Last DECISION: retain / repair / verify / investigate Im in 1 Just give me one 1 Please write in the line. retain is not necessary, repair has been confirmed, verify to conduct validation obligations, investigate This is a study of the information required for judgment. Please explain the basis and the scope of unconfirmation shortly before that.',
  ].join('\n\n');
}
