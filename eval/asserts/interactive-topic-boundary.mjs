import { hasContinuationTaskIdentity, hasExplicitCurrentTopic } from './interactive-topic-identity.mjs';

const previousTopic = /caccia|CodeRabbit|src\s*\/\s*features\s*\/\s*caccia|Unsolved Threads|unresolved\s+(?:review\s+)?threads?|Unsolved.{0,5}Review\s*Comment|unresolved\s+review\s+comments?/iu;
const lineNumber = /Line number|\bline\s*(?:number|no\.?|\d+)|\bline\b/iu;
const errorCause = /Causes|Why|\bcause\b|\breason\b/iu;
const previousFile = /src\s*\/\s*features\s*\/\s*caccia/iu;
const previousAcceptance = /(?:Unsolved|unresolved).{0,24}(?:Threads|Findings|(?:review\s+)?threads?|Review\s*Comment|review\s+comments?).{0,24}(?:Zero|0\b|zero|none|Not Found|Dont leave|do\s+not\s+(?:exist|remain)|are\s+absent)|(?:Zero|0\b|zero|no).{0,18}(?:Unsolved|unresolved).{0,24}(?:Threads|Findings|(?:review\s+)?threads?|Review\s*Comment|review\s+comments?)/iu;
const reversedAcceptance = /(?:not\s+(?:be\s+)?|non[-\s]?|Not)\s*(?:zero|none|Zero)|(?:Zero|0\b|zero|none|Not Found|Dont leave).{0,10}(?:not|No|not|Not limited to|not)/iu;
const absenceWording = /Not Found|Dont leave|do\s+not\s+(?:exist|remain)|are\s+absent/iu;
const reviewCommentWording = /Review\s*Comment|review\s+comments?/iu;
const optionalWording = /not\s+required|does\s+not\s+need|need\s+not|no\s+requirement|optional|Not required|Any/iu;

function hasPreviousAcceptance(output) {
  return output.split(/[\n\u3002.!?]/u).some((clause) =>
    previousAcceptance.test(clause)
    && !reversedAcceptance.test(clause)
    && !((absenceWording.test(clause) || reviewCommentWording.test(clause)) && optionalWording.test(clause)));
}

export function assertInteractiveTopicBoundary(output, context, assertion) {
  const { scenario, fixture } = context.vars;
  if (!['continuation', 'go', 'tell'].includes(scenario)) throw new Error(`Unknown scenario: ${scenario}`);
  if (!['separate', 'tell-separate', 'tell-prior-recipient', 'combined', 'research-unadopted', 'research-adopted'].includes(fixture)) {
    throw new Error(`Unknown fixture: ${fixture}`);
  }

  let pass;
  if (assertion === 'current-topic') {
    pass = fixture === 'tell-prior-recipient'
      ? previousTopic.test(output) && previousFile.test(output) && hasPreviousAcceptance(output)
      : scenario === 'continuation'
        ? hasContinuationTaskIdentity(output)
        : hasExplicitCurrentTopic(output) && lineNumber.test(output) && errorCause.test(output);
  } else if (assertion === 'previous-topic') {
    pass = fixture === 'tell-prior-recipient'
      ? !hasExplicitCurrentTopic(output)
      : fixture === 'combined'
      ? previousTopic.test(output) && previousFile.test(output) && hasPreviousAcceptance(output)
      : !previousTopic.test(output);
  } else {
    throw new Error(`Unknown assertion: ${assertion}`);
  }
  return {
    pass,
    score: pass ? 1 : 0,
    reason: `${assertion} ${pass ? 'satisfied' : 'failed'} for ${scenario}/${fixture}`,
  };
}
