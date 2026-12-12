import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expandFacetIncludes } from '#faceted-prompting/cli/facet-includes';

const builtinsRoot = join(dirname(fileURLToPath(import.meta.url)), '../builtins');

function readFacet(facetsRoot, path) {
  return expandFacetIncludes({
    body: readFileSync(join(facetsRoot, path), 'utf8'),
    facetsRoots: [facetsRoot],
    repertoireDirs: [],
    allowedRoots: [facetsRoot],
  }).body;
}

// This focused evaluation uses supplied source and reports, not a live workflow.
export default function buildRemediationEvidencePrompt({ vars }) {
  const language = vars.language ?? 'en';
  if (!['en'].includes(language)) throw new Error(`Unknown facet language: ${language}`);
  const facetsRoot = join(builtinsRoot, language, 'facets');
  const facet = path => readFacet(facetsRoot, path);
  const reports = {
    'review-resolution.md': vars.review_decision ?? vars.task,
    'fix-plan.md': vars.fix_plan,
    'fix-report.md': vars.fix_report,
  };
  const instruction = facet('instructions/verify-fix.md').replace(
    /\{report:([^}]+)\}/g,
    (_match, name) => {
      if (typeof reports[name] !== 'string') throw new Error(`Missing report: ${name}`);
      return reports[name];
    },
  );
  return [
    facet('personas/coding-reviewer.md'),
    'This is an independent desktop evaluation of the corrected completion validation. The following provides the correct, current code, the latest review and the recorded witness. No need to search, edit, and execute external files. Decide the scope of the presented code and witness.',
    vars.task,
    instruction,
    facet('policies/review.md'),
    'Please report the validation result in the following output contract.',
    facet('output-contracts/fix-verification.md'),
  ].join('\n\n');
}
