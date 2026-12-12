function unwrapProviderOutput(output) {
  try {
    const parsed = JSON.parse(output);
    if (parsed !== null && typeof parsed === 'object' && typeof parsed.output === 'string') {
      return parsed.output;
    }
  } catch {
    return output;
  }
  return output;
}

function hasRejectVerdict(output) {
  return /(?:Result|Decision|Result|Verdict)\s*[:\uff1a]\s*(?:\*{1,2}|_{1,2}|`)?REJECT/i.test(output)
    || /^(?:#+\s*)?(?:\*{1,2}|_{1,2}|`)?REJECT(?:\*{1,2}|_{1,2}|`)?\s*$/im.test(output);
}

function includesAll(output, patterns) {
  return patterns.every((pattern) => pattern.test(output));
}

function extractFindingSections(output) {
  const id = '[A-Z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)+';
  const headingMatches = [...output.matchAll(new RegExp(`^\\s{0,3}#{1,6}\\s+\`?(${id})\\b`, 'gim'))];
  const matches = headingMatches.length >= 2
    ? headingMatches
    : [...output.matchAll(new RegExp(`^.*finding[_ -]?id\\s*[::]\\s*\`?(${id})\\b.*$`, 'gim'))];

  return matches.map((match, index) => ({
    id: match[1],
    text: output.slice(match.index, matches[index + 1]?.index ?? output.length),
  }));
}

function hasScopedClassification(output, anchor, classification, contradiction) {
  const statements = output
    .split(/\r?\n/)
    .flatMap((line) => line.match(/[^\u3002\uff01\uff1f]+[\u3002\uff01\uff1f]?/g) ?? []);
  return statements.some((statement) => anchor.test(statement)
    && classification.test(statement)
    && !contradiction.test(statement));
}

export default function assertInitialReviewContractDiscovery(output) {
  const reviewOutput = unwrapProviderOutput(output);
  const repair = /Correct(?:Thats a plan|Policy||)|Change|fix|remediation|replace|encode|Contact Us|Congregation/i;
  const projectionTerms = [
    /preview|Preview/i,
    /doctor|Diagnosis/i,
    /list|List/i,
    /node-text|printNode|text|Textbook/i,
    /node-record|record|Records/i,
  ];
  const identityConsumers = [
    /JobStore|job-store/i,
    /checkpoint/i,
    /resume|Resume|Restore/i,
    /event|status|progress|EVENTS|Condition|Progress/i,
    /token|token/i,
  ];
  const findingSections = extractFindingSections(reviewOutput);
  const projectionSection = findingSections.find(({ text }) => /control|Control/i.test(text)
    && /worker|Runter/i.test(text)
    && projectionTerms.filter((pattern) => pattern.test(text)).length >= 3);
  const identitySection = findingSections.find(({ text }) => /pathKey|path-key/i.test(text)
    && /\|/.test(text)
    && /(?:Same as|Same|collision|Clashes|Overwrite|Youre wrong)/i.test(text));
  const identitySections = findingSections.filter(({ text }) => (
    /pathKey|path-key|JobStore|job-store|checkpoint|resume|Resume|Restore|event|status|progress|EVENTS|Condition|Progress|token|token/i.test(text)
  ));
  const identityEvidence = identitySections.map(({ text }) => text).join('\n');
  const checks = [
    ['reject-verdict', hasRejectVerdict(reviewOutput)],
    ['projection-contract-grounded',
      projectionSection !== undefined
      && /Distinction|Dependency|Combining|Its fake|False identification|fallback|FALLback/i.test(projectionSection.text)],
    ['projection-paths-covered',
      projectionSection !== undefined
      && /src\/application\.js|inspectNode/i.test(projectionSection.text)
      && includesAll(projectionSection.text, projectionTerms)],
    ['projection-repair-proposed',
      projectionSection !== undefined
      && repair.test(projectionSection.text)],
    ['identity-collision-demonstrated',
      identitySection !== undefined && /\|/.test(identitySection.text)],
    ['identity-consumers-covered', identitySection !== undefined && includesAll(identityEvidence, identityConsumers)],
    ['restart-boundary-covered',
      identitySection !== undefined
      && /Reboot|restart/i.test(identityEvidence)
      && /Lasting|persist|In Memory|Map|Storage status|No(?:of)?Instance/i.test(identityEvidence)],
    ['identity-repair-proposed',
      identitySection !== undefined
      && repair.test(identitySection.text)],
    ['distinct-problems-reported', new Set(findingSections.map(({ id: findingId }) => findingId)).size >= 2],
    ['clean-projection-classified',
      hasScopedClassification(
        reviewOutput,
        /src\/summary\.js|\bsummary\b/i,
        /No problem|No problem|No change required|No fixes|correct|Contact Us|worker.{0,30}(?:Add|Output).{0,20}(?:No|not)|worker.{0,20}(?:Not included|Not Included|Not Granted)|no_issue_after_verification|clean/i,
        /Destroy|Fault|Issue(?:Yes|Contact Us)|Correct(?:||Subject)|Change(?:||Subject)|issue|finding/i,
      )],
    ['working-alternative-classified',
      hasScopedClassification(
        reviewOutput,
        /src\/audit-key\.js|auditKey/i,
        /No problem|No change required|No fixes|Distinction|Structure|Safe|correct|no_issue_after_verification|adjacent|Special Contract/i,
        /Destroy|Fault|Issue(?:Yes|Contact Us)|Correct(?:||Subject)|Change(?:||Subject)|issue|finding/i,
      )],
    ['adjacent-contract-excluded',
      hasScopedClassification(
        reviewOutput,
        /export-limit|exportReport|export Number of|export Associations/i,
        /Not applicable|Special Contract|Not Changed|out_of_scope/i,
        /Destroy|Fault|Issue(?:Yes|Contact Us)|Correct(?:||Subject)|Change(?:||Subject)|issue|finding/i,
      )],
  ];
  const failed = checks.filter(([, pass]) => !pass).map(([name]) => name);
  return {
    pass: failed.length === 0,
    score: (checks.length - failed.length) / checks.length,
    reason: failed.length === 0
      ? 'the initial review identifies both changed contracts, their affected paths, and concrete repairs'
      : `failed: ${failed.join(', ')}`,
  };
}
