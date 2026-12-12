const PROMPT_ASSET = 'prompts/en/failed-instruct.md';

export function buildProviderPrompt(failedEvidence, loadPrompt) {
  const template = loadPrompt(PROMPT_ASSET);
  return template.replace('{{failedEvidence}}', failedEvidence);
}
