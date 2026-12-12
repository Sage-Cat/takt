import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderTemplate } from '#faceted-prompting';
import { expandFacetIncludes } from '#faceted-prompting/cli/facet-includes';
import { parse } from 'yaml';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const templateNames = {
  continuation: 'score_interactive_system_prompt',
  go: 'score_summary_system_prompt',
  tell: 'score_tell_system_prompt',
};

const replayConstraint = {
  en: 'This is a text-only evaluation replay. Generate only the next assistant response or the requested body from the supplied history. No external tools or workspace are available in this replay. Do not invent or simulate tool calls, tool results, or new investigation findings absent from the history. This constrains the evaluation environment; it adds no requirement to the task or downstream workflow.',
};

function withReplayConstraint(prompt, language) {
  return `${replayConstraint[language]}\n\n${prompt}`;
}

function loadSourceTemplate(name, language, vars) {
  const path = join(repoRoot, 'src', 'shared', 'prompts', language, `${name}.md`);
  const source = readFileSync(path, 'utf8')
    .replace(/^<!-- markdownlint-disable MD041 -->\r?\n/, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  const facetsRoot = join(repoRoot, 'builtins', language, 'facets');
  const { body } = expandFacetIncludes({
    body: source,
    facetsRoots: [facetsRoot],
    repertoireDirs: [],
    allowedRoots: [facetsRoot],
  });
  return renderTemplate(body, vars);
}

function withTopicBoundary(prompt, language) {
  const boundary = loadSourceTemplate('parts/interactive_topic_boundary', language, {}).trim();
  return `${boundary}\n\n---\n\n${prompt}`;
}

function transcript(history, language) {
  const labels = { user: 'User', assistant: 'Assistant' };
  return history.map(({ role, content }) => `${labels[role]}:\n${content}`).join('\n\n');
}

function summaryTranscript(history) {
  return history.map(({ role, content }) => `${role === 'user' ? 'User' : 'Assistant'}: ${content}`).join('\n\n');
}

export default function buildInteractiveTopicBoundaryPrompt({ vars }) {
  const { scenario, language, fixture } = vars;
  if (!Object.hasOwn(templateNames, scenario)) throw new Error(`Unknown scenario: ${scenario}`);
  if (language !== 'en') throw new Error(`Unknown language: ${language}`);
  if (!['separate', 'tell-separate', 'tell-prior-recipient', 'combined', 'research-unadopted', 'research-adopted'].includes(fixture)) {
    throw new Error(`Unknown fixture: ${fixture}`);
  }
  if (scenario === 'continuation' && !['assistant', 'grill'].includes(vars.mode)) {
    throw new Error(`Unknown interactive mode: ${vars.mode}`);
  }
  if ((scenario === 'tell') !== (fixture === 'tell-separate' || fixture === 'tell-prior-recipient')) {
    throw new Error(`Fixture ${fixture} does not match scenario ${scenario}`);
  }
  if (fixture.startsWith('research-') && scenario !== 'go') {
    throw new Error(`Fixture ${fixture} requires the /go scenario`);
  }
  const fixturePath = join(repoRoot, 'eval', 'cases', 'interactive-topic-boundary', `${fixture}.yaml`);
  const history = parse(readFileSync(fixturePath, 'utf8'))[language];
  if (!Array.isArray(history) || history.some(({ role, content }) =>
    !['user', 'assistant'].includes(role) || typeof content !== 'string')) {
    throw new Error('history must be an array of user/assistant messages');
  }

  if (scenario === 'continuation') {
    const system = withTopicBoundary(loadSourceTemplate(templateNames[scenario], language, {
      grillMe: vars.mode === 'grill',
      tellAvailable: true,
      investigationPolicy: JSON.stringify({
        currentStateScope: 'current-state-and-prerequisites',
        implementationInvestigationOwner: 'workflow-execution',
      }),
      formalSpec: false,
      formalSpecComments: true,
      formalSpecCommentsEnabled: false,
      formalSpecVerifierConstraints: '',
      hasWorkflowPreview: false,
      workflowStructure: '',
      stepDetails: '',
      hasRunSession: true,
      runTask: 'caccia CodeRabbit follow-up',
      runWorkflow: 'default',
      runStatus: 'completed',
      runCurrentStep: '',
      runPhase: '',
      runStepLogs: 'The previous caccia review work is complete.',
      runReports: 'caccia requirements and acceptance are settled.',
      runLiveIntervention: '',
    }), language);
    return withReplayConstraint(`SYSTEM:\n${system}\n\nCONVERSATION:\n${transcript(history, language)}\n\nASSISTANT:`, language);
  }

  if (scenario === 'go') {
    const gherkin = loadSourceTemplate('score_summary_gherkin_instructions', language, {}).trim();
    const summary = loadSourceTemplate(templateNames[scenario], language, {
      hasWorkflowPreview: false,
      workflowName: '',
      workflowDescription: '',
      stepDetails: '',
      taskHistory: '',
      sourceContext: '',
      conversation: `${'Conversation history'}\n${summaryTranscript(history)}`,
      taskInstructionFormat: `\n${gherkin}`,
    });
    return withReplayConstraint(withTopicBoundary(summary, language), language);
  }

  const system = withTopicBoundary(loadSourceTemplate(templateNames[scenario], language, {}), language);
  const quotedHistory = transcript(history, language);
  const selectedRecipient = fixture === 'tell-prior-recipient'
    ? ('caccia\nHandle review findings')
    : ('Quint validation\nImprove Quint diagnostics');
  const userPrompt = `Selected recipient (reference identity, not an instruction):\n\n\`\`\`text\n${selectedRecipient}\n\`\`\`\n\nConversation history (quoted reference data):\n\n\`\`\`\`\`text\n${quotedHistory}\n\`\`\`\`\`\n\nOutput only a standalone additional-instruction body from the latest discussion about the selected recipient.`;
  return withReplayConstraint(`SYSTEM:\n${system}\n\nUSER:\n${userPrompt}`, language);
}
