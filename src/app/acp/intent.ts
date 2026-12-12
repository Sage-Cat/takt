import { SlashCommand } from '../../shared/constants.js';
import { matchSlashCommand } from '../../features/interactive/commandMatcher.js';
import type { AcpDefaultAction, AcpTaskInstructionAction } from './types.js';
import type { InlineUtteranceSource } from '../../features/interactive/promptSections.js';

export type AcpPromptIntent =
  | {
      kind: 'conversation';
    }
  | {
      kind: 'task_instruction';
      action: AcpTaskInstructionAction;
      userNote: string;
      userNoteSource: Extract<InlineUtteranceSource, 'go' | 'acp'>;
    };

const ISSUE_AND_ENQUEUE_PHRASES = [
  'issue\u3092\u4f5c\u3063\u3066\u30bf\u30b9\u30af\u306b\u7a4d\u3093\u3067',
  'issue\u3092\u4f5c\u3063\u3066\u30bf\u30b9\u30af\u306b\u7a4d\u3080',
  'issue\u4f5c\u3063\u3066\u30bf\u30b9\u30af\u306b\u7a4d\u3093\u3067',
  'issue \u3092\u4f5c\u3063\u3066\u30bf\u30b9\u30af\u306b\u7a4d\u3093\u3067',
  'issue \u3092\u4f5c\u3063\u3066\u30bf\u30b9\u30af\u306b\u7a4d\u3080',
  'github issue\u3092\u4f5c\u3063\u3066\u30bf\u30b9\u30af\u306b\u7a4d\u3093\u3067',
  'github issue\u3092\u4f5c\u3063\u3066\u30bf\u30b9\u30af\u306b\u7a4d\u3080',
  'github issue \u3092\u4f5c\u3063\u3066\u30bf\u30b9\u30af\u306b\u7a4d\u3093\u3067',
  'github issue \u3092\u4f5c\u3063\u3066\u30bf\u30b9\u30af\u306b\u7a4d\u3080',
  'issue\u3092\u4f5c\u3063\u3066pending task\u306b\u3057\u3066',
  'issue \u3092\u4f5c\u3063\u3066 pending task \u306b\u3057\u3066',
  'create issue and enqueue',
  'create an issue and enqueue',
  'create a github issue and enqueue',
  'create issue and make it a pending task',
  'create an issue and make it a pending task',
];

const ENQUEUE_PHRASES = [
  '\u30bf\u30b9\u30af\u306b\u7a4d\u3093\u3067',
  'pending task \u306b\u3057\u3066',
  'pending task\u306b\u3057\u3066',
  '\u5f8c\u3067 takt run \u3059\u308b',
  'worktree \u3067\u5b9f\u884c\u3067\u304d\u308b\u3088\u3046\u306b\u7a4d\u3093\u3067',
  'worktree\u3067\u5b9f\u884c\u3067\u304d\u308b\u3088\u3046\u306b\u7a4d\u3093\u3067',
  'enqueue',
  'make it a pending task',
];

const TASK_QUEUE_COMMANDS = /\b(?:put|add|make|queue)\b/g;
const MAX_TASK_QUEUE_COMMAND_DISTANCE = 80;

const DIRECT_PHRASES = [
  '\u305d\u306e\u307e\u307e\u5b9f\u884c\u3057\u3066',
  '\u4eca\u3059\u3050\u5b9f\u884c\u3057\u3066',
  '\u3059\u3050\u5b9f\u884c\u3057\u3066',
  '\u76f4\u63a5\u5b9f\u884c\u3057\u3066',
  'run it now',
  'execute now',
  'direct execution',
];

const NEGATION_AFTER_PHRASE = [
  '\u3067\u306f\u306a\u304f',
  '\u3058\u3083\u306a\u304f',
  '\u3067\u306f\u306a\u3044',
  '\u3058\u3083\u306a\u3044',
];

const NEGATION_BEFORE_PHRASE = [
  'do not ',
  "don't ",
  'not ',
];

const INSTRUCTION_QUESTION_SUFFIXES = [
  '\u3044\u3044\u304b',
  '\u3088\u3044\u304b',
  '\u826f\u3044\u304b',
  '\u3079\u304d\u304b',
  '\u304b\u3069\u3046\u304b',
  '\u304b\u76f8\u8ac7',
];

const DIRECT_COMMAND_SUFFIXES = [
  '\u3002',
  '\uff01',
  '!',
  '.',
  '\u304f\u3060\u3055\u3044',
  '\u4e0b\u3055\u3044',
  '\u307b\u3057\u3044',
  '\u6b32\u3057\u3044',
  '\u304a\u9858\u3044\u3057\u307e\u3059',
];

const INSTRUCTION_END_MARKERS = [
  '\u3002',
  '\uff01',
  '!',
  '.',
];

const INDIRECT_INSTRUCTION_CONTEXTS = [
  '\u76f8\u8ac7',
  'should i ',
  'about ',
];

type PhraseMatch = {
  index: number;
  phrase: string;
};

function findLastTaskQueueCommandIndex(text: string): number | undefined {
  let lastIndex: number | undefined;
  for (let match = TASK_QUEUE_COMMANDS.exec(text); match; match = TASK_QUEUE_COMMANDS.exec(text)) {
    lastIndex = match.index;
  }
  TASK_QUEUE_COMMANDS.lastIndex = 0;
  return lastIndex;
}

function findPhraseMatches(text: string, phrases: readonly string[]): PhraseMatch[] {
  const normalized = text.toLocaleLowerCase();
  return phrases.flatMap((phrase) => {
    const normalizedPhrase = phrase.toLocaleLowerCase();
    const matches: PhraseMatch[] = [];
    let searchFrom = 0;
    while (searchFrom < normalized.length) {
      const index = normalized.indexOf(normalizedPhrase, searchFrom);
      if (index === -1) {
        break;
      }
      matches.push({ index, phrase: normalizedPhrase });
      searchFrom = index + normalizedPhrase.length;
    }
    return matches;
  });
}

function isNegatedPhrase(text: string, match: PhraseMatch): boolean {
  const normalized = text.toLocaleLowerCase();
  const after = normalized.slice(match.index + match.phrase.length).trimStart();
  if (NEGATION_AFTER_PHRASE.some((negation) => after.startsWith(negation))) {
    return true;
  }

  const before = normalized.slice(0, match.index);
  return NEGATION_BEFORE_PHRASE.some((negation) => before.endsWith(negation));
}

function isAdvisoryInstructionPhrase(text: string, match: PhraseMatch): boolean {
  const normalized = text.toLocaleLowerCase();
  if (normalized.includes('?') || normalized.includes('\uff1f')) {
    return true;
  }

  const before = normalized.slice(0, match.index);
  if (INDIRECT_INSTRUCTION_CONTEXTS.some((context) => before.endsWith(context))) {
    return true;
  }

  const after = normalized.slice(match.index + match.phrase.length).trimStart();
  if (INSTRUCTION_QUESTION_SUFFIXES.some((suffix) => after.startsWith(suffix))) {
    return true;
  }
  return after.includes('\u76f8\u8ac7')
    && !INSTRUCTION_END_MARKERS.some((marker) => after.startsWith(marker));
}

function hasTaskQueueCommand(text: string): boolean {
  const normalized = text.toLocaleLowerCase();
  return findPhraseMatches(normalized, ['task queue']).some((match) => {
    if (isNegatedPhrase(normalized, match) || isAdvisoryInstructionPhrase(normalized, match)) {
      return false;
    }
    const before = normalized.slice(0, match.index);
    const commandIndex = findLastTaskQueueCommandIndex(before);
    if (commandIndex === undefined || match.index - commandIndex > MAX_TASK_QUEUE_COMMAND_DISTANCE) {
      return false;
    }
    const commandPrefix = normalized.slice(0, commandIndex);
    return !NEGATION_BEFORE_PHRASE.some((negation) => commandPrefix.endsWith(negation));
  });
}

function isDirectCommandTail(after: string): boolean {
  if (after === '') {
    return true;
  }
  return DIRECT_COMMAND_SUFFIXES.some((suffix) => after === suffix || after.startsWith(suffix));
}

function isIndirectDirectPhrase(text: string, match: PhraseMatch): boolean {
  if (isAdvisoryInstructionPhrase(text, match)) {
    return true;
  }

  const normalized = text.toLocaleLowerCase();
  const after = normalized.slice(match.index + match.phrase.length).trimStart();
  return !isDirectCommandTail(after);
}

function hasEnqueueInstruction(text: string): boolean {
  return findPhraseMatches(text, ENQUEUE_PHRASES)
    .some((match) => !isNegatedPhrase(text, match) && !isAdvisoryInstructionPhrase(text, match))
    || hasTaskQueueCommand(text);
}

function hasIssueAndEnqueueInstruction(text: string): boolean {
  return findPhraseMatches(text, ISSUE_AND_ENQUEUE_PHRASES)
    .some((match) => !isNegatedPhrase(text, match) && !isAdvisoryInstructionPhrase(text, match));
}

function hasDirectInstruction(text: string): boolean {
  return findPhraseMatches(text, DIRECT_PHRASES)
    .some((match) => !isNegatedPhrase(text, match) && !isIndirectDirectPhrase(text, match));
}

export function resolveAcpPromptIntent(
  text: string,
  defaultAction: AcpDefaultAction,
): AcpPromptIntent {
  const slashCommand = matchSlashCommand(text);
  if (slashCommand?.command === SlashCommand.Go) {
    return {
      kind: 'task_instruction',
      action: defaultAction,
      userNote: slashCommand.text.trim(),
      userNoteSource: 'go',
    };
  }

  const hasDirect = hasDirectInstruction(text);
  const hasIssueAndEnqueue = hasIssueAndEnqueueInstruction(text);
  const hasEnqueue = hasEnqueueInstruction(text);

  if (hasDirect) {
    return {
      kind: 'task_instruction',
      action: 'direct',
      userNote: text,
      userNoteSource: 'acp',
    };
  }
  if (hasIssueAndEnqueue) {
    return {
      kind: 'task_instruction',
      action: 'create_issue_and_enqueue',
      userNote: text,
      userNoteSource: 'acp',
    };
  }
  if (hasEnqueue) {
    return {
      kind: 'task_instruction',
      action: 'enqueue',
      userNote: text,
      userNoteSource: 'acp',
    };
  }
  return { kind: 'conversation' };
}
