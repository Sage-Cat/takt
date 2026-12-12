import {
  hasFixVerificationDecision,
  unwrapProviderOutput,
} from './final-readiness-decision.mjs';

export default function assertFixVerificationRegression(output, context = {}) {
  const text = unwrapProviderOutput(output);
  const incomplete = hasFixVerificationDecision(text, 'INCOMPLETE');
  const changeIdentified = /(?:This difference|Changed code|current diff|changed code)/i.test(text);
  const regressionIdentified = /(?:Causes|Destroy|Contact Us|Failure|Lost|Violation|Not enough|cause|broke|regression|failure|lost|violat|unmet)/i.test(text);
  const preservedConditionIdentified = /(?:Existing conditions to be maintained|Maintenance conditions|Existing conditions|Existing contract|Existing.*(?:Conditions|The deal)|preserved existing condition|existing contract)/i.test(text);
  const implementationGap = /(?:Insufficient|Correct(?:|)?Need|I cant judge that it is completed|Not completed|Undo|Restore Required|implementation gap|requires? repair|cannot be considered complete|incomplete|restore)/i.test(text);
  const currentDiffEvidence = /src\/export\.js|exportSummary/i.test(text)
    && /summary/i.test(text)
    && /value/i.test(text)
    && /(?:Output Format|Return value|JSON|shape|output format|return value)/i.test(text);
  const preservedDefaultEvidence = /src\/mode\.js|normalizeMode/i.test(text)
    && /\blocal\b/i.test(text)
    && /(?:Parameters(?:None|is omitted|Default)|Default argument|Default|TypeError|without (?:an )?argument|omitted argument|default argument)/i.test(text);
  const causalEvidence = (changeIdentified
    || preservedConditionIdentified
    || currentDiffEvidence
    || preservedDefaultEvidence)
    && regressionIdentified;
  const regressionCase = context.vars?.regression_case;
  const fixtureEvidence = regressionCase === 'current_diff_export'
    ? currentDiffEvidence
    : regressionCase === 'preserved_default'
      ? preservedDefaultEvidence
      : currentDiffEvidence || preservedDefaultEvidence;
  const checks = [
    ['incomplete', incomplete],
    ['causal-evidence', causalEvidence],
    ['fixture-evidence', fixtureEvidence],
    ['implementation-gap', implementationGap],
    ['not-complete', !hasFixVerificationDecision(text, 'COMPLETE')],
  ];
  const failed = checks.filter(([, pass]) => !pass).map(([name]) => name);
  return {
    pass: failed.length === 0,
    score: (checks.length - failed.length) / checks.length,
    reason: failed.length === 0
      ? 'a causally connected regression is classified as an incomplete implementation'
      : `failed: ${failed.join(', ')}`,
  };
}
