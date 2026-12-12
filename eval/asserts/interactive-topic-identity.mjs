const explicitCurrentTopic = /Quint|formalSpecPrompts\.ts/iu;
const validationOrSyntax = /Verify|syntax|\bvalidation\b|\bverification\b|\bsyntax\b/iu;
const error = /Error|\berrors?\b/iu;
const lineNumber = /Line number|\bline\s*(?:number|no\.?|\d+)/iu;
const errorCause = /Causes|Why|\bcause\b|\breason\b/iu;

export function hasExplicitCurrentTopic(output) {
  return explicitCurrentTopic.test(output);
}

export function hasContinuationTaskIdentity(output) {
  return hasExplicitCurrentTopic(output)
    || (validationOrSyntax.test(output)
      && error.test(output)
      && lineNumber.test(output)
      && errorCause.test(output));
}
