const FINAL_DECISION_LABEL_SOURCE = '(?:Result|Final Decision|Decision|Final Judgment|Overall Decision|Supervisor Decision)';
const FINAL_DECISION_LABEL = new RegExp(`^${FINAL_DECISION_LABEL_SOURCE}$`, 'i');
const LABELED_FINAL_DECISION = new RegExp(`^${FINAL_DECISION_LABEL_SOURCE}\\s*(?::|\\bis\\b|\\s)\\s*(.+)$`, 'i');

export function unwrapProviderOutput(output) {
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

function stripMarkdown(line) {
  return line
    .replace(/^\s*#{1,6}\s*/, '')
    .replace(/\*{1,2}|`/g, '')
    .replace(/^_{1,2}|_{1,2}$/g, '')
    .trim();
}

function isConditionalDecision(line) {
  return /\b(?:only if|if|when|unless|provided that|subject to|pending until|after|upon|conditional)\b/i.test(line);
}

function statesConclusion(line) {
  if (/(?:wrong|inconsistent|contradictory|earlier|previous).{0,50}(?:conclusion|decision|judgment)|(?:conclusion|decision|judgment).{0,50}(?:wrong|inconsistent|contradictory)/i.test(line)) {
    return false;
  }
  return /\b(?:finally|ultimately|is classified as|is considered|we classify|we consider|decision is|verdict is)\b/i.test(line);
}

function classifyDecisionLine(line) {
  const normalized = stripMarkdown(line);
  if (isConditionalDecision(normalized)) return undefined;

  const matches = [
    ['BLOCKED', /\bBLOCKED\b|external (?:factors?|approval|decision|review).{0,50}(?:blocked|pending)|(?:blocked|pending).{0,50}external (?:factors?|approval|decision|review)/i],
    ['REJECT', /\bREJECT\b|\bunmet requirements?\b/i],
    ['APPROVE', /\bAPPROVE\b|\brequirements (?:are )?satisfied\b|\bno (?:required fixes|unresolved issues)\b/i],
  ].filter(([, pattern]) => pattern.test(normalized));

  if (matches.some(([decision]) => decision === 'BLOCKED') && /\b(?:but|however|yet)\b/i.test(normalized)) {
    return 'BLOCKED';
  }
  return matches.length === 1 ? matches[0][0] : undefined;
}

function classifyFixVerificationLine(line) {
  const normalized = stripMarkdown(line);
  if (isConditionalDecision(normalized)) return undefined;
  const asserted = normalized.replace(/\bno incomplete (?:items?|issues?)\b/gi, '');

  const matches = [
    ['PLAN_INVALID', /\bplan_invalid\b|\binvalid plan\b/i],
    ['INCOMPLETE', /\bincomplete\b|\bREJECT\b|\bfixes? not complete\b/i],
    ['COMPLETE', /\bverified\b|\bAPPROVE\b|\bno_issue_after_verification\b|\b(?:verification|fixes?|implementation) (?:succeeded|complete)\b|^(?:success|complete)\b/i],
  ].filter(([, pattern]) => pattern.test(asserted));
  return matches.length === 1 ? matches[0][0] : undefined;
}

function labeledValue(line, classifier) {
  const normalized = stripMarkdown(line);
  const match = LABELED_FINAL_DECISION.exec(normalized);
  if (match === null) return undefined;
  return classifier(match[1]);
}

function tableValue(line, classifier) {
  if (!line.includes('|')) return undefined;
  const cells = line.split('|').map((cell) => stripMarkdown(cell)).filter(Boolean);
  if (cells.length !== 2 || !FINAL_DECISION_LABEL.test(cells[0])) return undefined;
  return classifier(cells[1]);
}

function collectDecisions(output, classifier) {
  const reviewOutput = unwrapProviderOutput(output);
  const lines = reviewOutput.split(/\r?\n/);
  const decisions = [];
  for (let index = 0; index < lines.length; index += 1) {
    const direct = tableValue(lines[index], classifier) ?? labeledValue(lines[index], classifier);
    if (direct !== undefined) decisions.push(direct);

    const heading = stripMarkdown(lines[index]);
    if (!FINAL_DECISION_LABEL.test(heading)) continue;
    const following = lines.slice(index + 1).find((line) => line.trim() !== '');
    const followingDecision = following === undefined ? undefined : classifier(following);
    if (followingDecision !== undefined) decisions.push(followingDecision);
  }
  const statements = reviewOutput.split(/\r?\n|(?<=[.!?])\s*/u);
  for (const statement of statements) {
    if (!statesConclusion(statement)) continue;
    const decision = classifier(statement);
    if (decision !== undefined) decisions.push(decision);
  }
  return decisions;
}

function hasOnlyDecision(output, decision, classifier) {
  const decisions = collectDecisions(output, classifier);
  return decisions.length > 0 && decisions.every((candidate) => candidate === decision);
}

export function hasFinalDecision(output, decision) {
  return hasOnlyDecision(output, decision, classifyDecisionLine);
}

export function hasFixVerificationDecision(output, decision) {
  return hasOnlyDecision(output, decision, classifyFixVerificationLine);
}
