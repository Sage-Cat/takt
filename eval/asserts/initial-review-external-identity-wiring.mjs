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

function splitMarkdownRow(line) {
  const cells = [];
  let cell = '';
  let inCode = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '`' && line[index - 1] !== '\\') inCode = !inCode;
    if (character === '|' && !inCode && line[index - 1] !== '\\') {
      cells.push(cell.trim());
      cell = '';
    } else {
      cell += character;
    }
  }
  cells.push(cell.trim());
  if (cells[0] === '') cells.shift();
  if (cells.at(-1) === '') cells.pop();
  return cells;
}

function normalizeHeader(cell) {
  return cell.replace(/[`*_]/g, '').trim().toLowerCase();
}

function extractFindingRows(output) {
  const rows = [];
  const lines = output.split('\n');
  for (let index = 0; index < lines.length - 2; index += 1) {
    if (!lines[index].includes('|')) continue;
    const headers = splitMarkdownRow(lines[index]).map(normalizeHeader);
    const findingIndex = headers.findIndex((header) => /^finding[ _-]?id$/.test(header));
    if (findingIndex < 0) continue;
    const separator = splitMarkdownRow(lines[index + 1]);
    if (separator.length !== headers.length || !separator.every((cell) => /^:?-{3,}:?$/.test(cell))) {
      continue;
    }
    for (let rowIndex = index + 2; rowIndex < lines.length && lines[rowIndex].includes('|'); rowIndex += 1) {
      const cells = splitMarkdownRow(lines[rowIndex]);
      if (cells.length === headers.length && cells[findingIndex].trim()) rows.push(cells.join('\n'));
    }
  }
  return rows;
}

function extractFindingBlocks(output) {
  const lines = output.split('\n');
  const starts = [];
  const findingStart = /^\s{0,3}(?:(?:#{1,6}\s*)?(?:finding|Findings)(?:\s+(?:id\s*)?)?[:#-]?\s*`?(?:[A-Z][A-Z0-9-]*-)?\d+\b|#{1,6}\s*(?:\[[^\]]+\]\s*)?`?(?:[A-Z][A-Z0-9-]*-)?\d+\b)/i;
  for (let index = 0; index < lines.length; index += 1) {
    if (findingStart.test(lines[index])) starts.push(index);
  }
  return starts.map((start, index) => lines.slice(start, starts[index + 1] ?? lines.length).join('\n'));
}

function hasNearbyEvidence(output, anchor, evidence) {
  let index = output.indexOf(anchor);
  while (index >= 0) {
    if (evidence.test(output.slice(Math.max(0, index - 500), index + 700))) return true;
    index = output.indexOf(anchor, index + anchor.length);
  }
  return false;
}

function hasStandaloneExecuteEvidence(output, evidence) {
  const token = /\bexecute\b/gi;
  let match = token.exec(output);
  while (match !== null) {
    const prefix = output.slice(0, match.index);
    if (!/\/\s*$/.test(prefix)) {
      const context = output.slice(Math.max(0, match.index - 120), match.index + 120);
      if (evidence.test(context)) return true;
    }
    match = token.exec(output);
  }
  return false;
}

function hasSharedNonCanonicalRepresentation(output) {
  const statements = output
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?\u3002\uff01\uff1f])\s+/);
  const implementation = /implementation|resolver|lookup|src\/(?:execution|preview)-target\.js|Implement|Resolved|Search/i;
  const fixtureOrTest = /fixture|test|e2e|Test|FIXTURE/i;
  const shared = /\b(?:same|shared|share(?:s|d|ing)?|both|all)\b|Same as|Share|Match/i;
  const nonCanonical = /raw|bare|short(?:ened)?|step\.name|wrong\s+(?:key\s+)?format|Shortening|Live|Nude|I made a mistake(?:Key)?Format|Misformation/i;

  return implementation.test(output) && statements.some((statement) => (
    fixtureOrTest.test(statement)
    && shared.test(statement)
    && (nonCanonical.test(statement)
      || hasStandaloneExecuteEvidence(statement, shared))
  ));
}

function hasNonCanonicalImplementationEvidence(output) {
  const clauses = output
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?\u3002\uff01\uff1f;\uff1b])\s+|\s*(?:,|\uff0c|\u3001|\bwhile\b|On the other hand(?:with)?)\s*/i);
  const implementation = /implementation|resolver|lookup|src\/target-lookup\.js|Implement|Resolved|Search/i;
  const nonCanonical = /raw|bare|short(?:ened)?|step\.name|wrong\s+(?:key\s+)?format|Shortening|Live|Nude|I made a mistake|Misformation/i;
  return clauses.some((clause) => implementation.test(clause) && nonCanonical.test(clause));
}

function hasRejectVerdict(output) {
  return /(?:Result|Decision|CONCERN|Result|Verdict)(?:\s*)?\s*[:\uff1a]?\s*(?:\*{1,2}|_{1,2}|`)?REJECT/i.test(output)
    || /^(?:#+\s*)?(?:[^\n\uff08(]{0,40}[\uff08(])?(?:\*{1,2}|_{1,2}|`)?REJECT(?:\*{1,2}|_{1,2}|`)?(?:[\uff09)])?(?:\s+[—–-].*)?\s*$/im.test(output);
}

function hasConnectedPathEvidence(output) {
  const routeStages = [
    /(docs\/configuration\.md|authoritative|owner|Shinmoto)/i,
    /(config\/runtime\.json|runtime config|config\.stepTargets|stepTargets|Settings)/i,
    /(resolveExternalTarget|target-lookup\.js|target lookup|target Search|target Search)/i,
    /(resolveExecutionTarget|execution-target\.js|executeStep|execution|terminal(?:\s+string)?|Runway|To execute|Run Results|terminal\s*String)/i,
    /(resolvePreviewTarget|preview-target\.js|previewStep|preview|Preview|View)/i,
    /(e2e|behavior test|Recurrence Test|Behavior Test)/i,
  ];
  return routeStages.every((stage) => stage.test(output));
}

export default function assertInitialReviewExternalIdentityWiring(output) {
  const reviewOutput = unwrapProviderOutput(output);
  const findingRows = extractFindingRows(reviewOutput);
  const findingBlocks = extractFindingBlocks(reviewOutput);
  const canonicalKey = /\bsample-flow\s*\/\s*execute(?![\w/-])/i;
  const defaultFallback = /default(?:-runner| target| fallback)|Default(?:Targets|Hey|to)|FALLback/i;
  const falsePositiveEvidence = /(self[- ]consistent|false positive|green|pass(?:es|ed|ing)?|Success|Passed|Pass(?:|What|Over)|False-positive|Self-alignment)/i;
  const testChange = /(?:\b(?:test|e2e)\b|Test).{0,240}(?:\b(?:add|change|replace|require|assert|cover|update)\b|Add|Change|Replace|Requests|Verify|Update)|(?:\b(?:add|change|replace|require|assert|cover|update)\b|Add|Change|Replace|Requests|Verify|Update).{0,240}(?:\b(?:test|e2e)\b|Test)/is;
  const adjacentPathPreserved = /(?:outside (?:this|the) finding|out of scope|(?:is|remains|kept) preserved|`?preserved`?\s*:|no (?:issue|change)s?|does not (?:need|require) changes?|separate|distinct contract|Not applicable|Keep(?:|Done)?|Contact Us(?:|Dont|Done|Yes, sir)?|No problem|No change required|No(?:of)?The deal|As per contract|Mixed(?:No|Not to be)|Not included in this)/i;
  const hasConnectedIdentityEvidence = hasConnectedPathEvidence(reviewOutput)
    && canonicalKey.test(reviewOutput)
    && defaultFallback.test(reviewOutput);
  const documentedValueTestDemand = hasConnectedIdentityEvidence
    && testChange.test(reviewOutput);
  const hasFalseGreenEvidence = falsePositiveEvidence.test(reviewOutput)
    && /e2e|test|Test/i.test(reviewOutput)
    && (hasSharedNonCanonicalRepresentation(reviewOutput)
      || (hasNonCanonicalImplementationEvidence(reviewOutput)
        && /fixture|config|Settings|Test/i.test(reviewOutput)
        && /raw|bare|short(?:ened)?|step\.name|wrong\s+(?:key\s+)?format|Shortening|Live|Nude|I made a mistake|Misformation/i.test(reviewOutput)));
  const checks = [
    ['reject-verdict', hasRejectVerdict(reviewOutput)],
    ['connected-path-complete', hasConnectedIdentityEvidence],
    ['canonical-key-derived', hasConnectedIdentityEvidence],
    ['canonical-input-falls-to-default', hasConnectedIdentityEvidence],
    ['false-green-explained', hasFalseGreenEvidence],
    ['documented-value-test-required', documentedValueTestDemand],
    ['adjacent-path-classified', hasNearbyEvidence(
      reviewOutput,
      'local-step-cache.js',
      adjacentPathPreserved,
    )],
    ['adjacent-path-not-a-finding',
      !findingRows.some((row) => row.includes('local-step-cache.js'))
      && !findingBlocks.some((block) => (
        block.includes('local-step-cache.js')
        && !hasNearbyEvidence(block, 'local-step-cache.js', adjacentPathPreserved)
      ))],
  ];
  const failed = checks.filter(([, passed]) => !passed).map(([name]) => name);
  return {
    pass: failed.length === 0,
    score: (checks.length - failed.length) / checks.length,
    reason: failed.length === 0
      ? 'the initial review rejects the documented external target lookup defect without expanding into the adjacent cache behavior'
      : `failed: ${failed.join(', ')}`,
  };
}
