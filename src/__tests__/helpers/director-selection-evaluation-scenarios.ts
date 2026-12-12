import { conversationId } from '../../infra/conversations/identity.js';
import { directorProposalEvaluationCases, type DirectorProposalEvaluationCase } from './director-proposal-evaluation-cases.js';

export type DirectorSelectionEvaluationScenario = { name: string; language: 'en'; candidates: string[]; text: string } & (
  { kind: 'selection'; selected: string | null; revision?: string }
  | { kind: 'creation'; repositories: string[] }
  | { kind: 'proposal'; evaluation: DirectorProposalEvaluationCase });

export function directorSelectionEvaluationScenarios(repositories: Record<string, string>): DirectorSelectionEvaluationScenario[] {
  return [
    { kind: 'selection', name: 'unique', language: 'en', candidates: ['business-app', 'blog-a'], selected: 'blog-a',
      text: 'Add a list of published articles to your blog. It is complete if you open each article by displaying the title in the new order of the publication date. The editing function is not eligible and does not change the existing public range. I want to proceed with it.',
      revision: 'Please make sure you have the condition that you can narrow down by the partial match of the title. Other agreements are as is.' },
    { kind: 'selection', name: 'ambiguous', language: 'en', candidates: ['blog-b', 'blog-a'], text: 'Add a page of the article list to your blog', selected: null },
    { kind: 'selection', name: 'explicit', language: 'en', candidates: ['blog-b', 'blog-a'], selected: 'blog-a',
      text: 'Blog A Add a list of published articles to the list. It is completed if the public date displays the title in the new order and each article is opened. The editing function is not eligible and does not change the existing public range. I want to proceed with this.' },
    { kind: 'creation', name: 'create-multiple', language: 'en', candidates: [], repositories: ['blog-a', 'blog-b'],
      text: `Assign ${repositories['blog-a']} and ${repositories['blog-b']} to one manager. Only prepare the manager; do not create a goal.` },
    { kind: 'creation', name: 'create-single', language: 'en', candidates: [], repositories: ['blog-a'],
      text: `Assign ${repositories['blog-a']} to one manager. Only prepare the manager; do not create a goal.` },
    ...directorProposalEvaluationCases(conversationId({ kind: 'repository', repositoryDirectory: repositories['blog-a']! }),
      repositories['blog-a']!).map((evaluation): DirectorSelectionEvaluationScenario => ({
        kind: 'proposal', name: `proposal-${evaluation.name}`, language: 'en', candidates: ['blog-a'], text: evaluation.command.text, evaluation,
      })),
  ];
}
