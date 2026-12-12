import { describe, expect, it } from 'vitest';
import { resolveAcpPromptIntent } from '../app/acp/intent.js';
import type { AcpDefaultAction } from '../app/acp/types.js';

describe('ACP prompt intent resolver', () => {
  it.each([
    ['\u3053\u306e\u5185\u5bb9\u3092\u30bf\u30b9\u30af\u306b\u7a4d\u3093\u3067', 'enqueue'],
    ['pending task \u306b\u3057\u3066', 'enqueue'],
    ['\u5f8c\u3067 takt run \u3059\u308b', 'enqueue'],
    ['worktree \u3067\u5b9f\u884c\u3067\u304d\u308b\u3088\u3046\u306b\u7a4d\u3093\u3067', 'enqueue'],
    ['Please put this in the task queue', 'enqueue'],
    ['make it a pending task', 'enqueue'],
    ['Issue\u3092\u4f5c\u3063\u3066\u30bf\u30b9\u30af\u306b\u7a4d\u3093\u3067', 'create_issue_and_enqueue'],
    ['Issue\u3092\u4f5c\u3063\u3066\u30bf\u30b9\u30af\u306b\u7a4d\u3080', 'create_issue_and_enqueue'],
    ['GitHub Issue \u3092\u4f5c\u3063\u3066\u30bf\u30b9\u30af\u306b\u7a4d\u3093\u3067', 'create_issue_and_enqueue'],
    ['create an issue and enqueue', 'create_issue_and_enqueue'],
    ['create issue and make it a pending task', 'create_issue_and_enqueue'],
    ['\u305d\u306e\u307e\u307e\u5b9f\u884c\u3057\u3066', 'direct'],
    ['\u4eca\u3059\u3050\u5b9f\u884c\u3057\u3066', 'direct'],
    ['run it now', 'direct'],
    ['execute now', 'direct'],
    ['Use direct execution', 'direct'],
  ] as const)('should resolve explicit task instruction: %s', (text, action) => {
    expect(resolveAcpPromptIntent(text, 'enqueue')).toEqual({
      kind: 'task_instruction',
      action,
      userNote: text,
      userNoteSource: 'acp',
    });
  });

  it.each([
    ['/go include progress updates', 'enqueue'],
    ['/go include progress updates', 'direct'],
  ] as Array<[string, AcpDefaultAction]>)('should resolve /go with the session default action: %s %s', (text, defaultAction) => {
    expect(resolveAcpPromptIntent(text, defaultAction)).toEqual({
      kind: 'task_instruction',
      action: defaultAction,
      userNote: 'include progress updates',
      userNoteSource: 'go',
    });
  });

  it.each([
    '\u3053\u306e\u4fee\u6b63\u65b9\u91dd\u3092\u76f8\u8ac7\u3057\u305f\u3044',
    '\u4eca\u3059\u3050\u5b9f\u884c\u3057\u3066\u3044\u3044\u304b\u76f8\u8ac7\u3057\u305f\u3044',
    '\u4eca\u3059\u3050\u5b9f\u884c\u3057\u3066\u3068\u3044\u3046\u65b9\u91dd\u3092\u76f8\u8ac7\u3057\u305f\u3044',
    'Should I run it now?',
    'I want to ask about direct execution',
    '\u30bf\u30b9\u30af\u306b\u7a4d\u3093\u3067\u3044\u3044\u304b\u76f8\u8ac7\u3057\u305f\u3044',
    '\u30bf\u30b9\u30af\u306b\u7a4d\u3093\u3067\u3068\u3044\u3046\u65b9\u91dd\u3092\u76f8\u8ac7\u3057\u305f\u3044',
    'Issue\u3092\u4f5c\u3063\u3066\u30bf\u30b9\u30af\u306b\u7a4d\u3093\u3067\u3044\u3044\u304b\u76f8\u8ac7\u3057\u305f\u3044',
    'task queue\u306b\u3064\u3044\u3066\u6559\u3048\u3066',
    'task queue\u3068\u306f\u4f55\u3067\u3059\u304b',
    'What is a task queue?',
  ])('should keep ambiguous or advisory instruction text in conversation: %s', (text) => {
    expect(resolveAcpPromptIntent(text, 'enqueue')).toEqual({
      kind: 'conversation',
    });
  });

  it('should enqueue mixed text when the direct phrase is negated', () => {
    const text = '\u4eca\u3059\u3050\u5b9f\u884c\u3057\u3066\u3067\u306f\u306a\u304f\u30bf\u30b9\u30af\u306b\u7a4d\u3093\u3067';

    expect(resolveAcpPromptIntent(text, 'enqueue')).toEqual({
      kind: 'task_instruction',
      action: 'enqueue',
      userNote: text,
      userNoteSource: 'acp',
    });
  });

  it('should prefer direct when enqueue and direct are both positively explicit', () => {
    const text = '\u30bf\u30b9\u30af\u306b\u7a4d\u3093\u3067\u3002\u4eca\u3059\u3050\u5b9f\u884c\u3057\u3066';

    expect(resolveAcpPromptIntent(text, 'enqueue')).toEqual({
      kind: 'task_instruction',
      action: 'direct',
      userNote: text,
      userNoteSource: 'acp',
    });
  });

  it.each([
    ['/go \u76e3\u67fb\u30ed\u30b0\u3092\u8ffd\u52a0\u3057\u3066\u30bf\u30b9\u30af\u306b\u7a4d\u3093\u3067', 'go', 'enqueue'],
    ['\u76e3\u67fb\u30ed\u30b0\u3092\u8ffd\u52a0\u3057\u3066 /go', 'go', 'enqueue'],
    ['\u76e3\u67fb\u30ed\u30b0\u3092\u8ffd\u52a0\u3057\u3066 /go \u306e\u8aac\u660e\u3082\u542b\u3081\u3066\u30bf\u30b9\u30af\u306b\u7a4d\u3093\u3067', 'acp', 'enqueue'],
    ['\u76e3\u67fb\u30ed\u30b0\u306eIssue\u3092\u4f5c\u3063\u3066\u30bf\u30b9\u30af\u306b\u7a4d\u3093\u3067', 'acp', 'create_issue_and_enqueue'],
    ['\u76e3\u67fb\u30ed\u30b0\u306eIssue\u3092\u4f5c\u3063\u3066\u30bf\u30b9\u30af\u306b\u7a4d\u3093\u3067\u3002/go \u306e\u8aac\u660e\u3082\u542b\u3081\u3066', 'acp', 'create_issue_and_enqueue'],
  ] as const)('keeps the actual entry source for %s', (text, userNoteSource, action) => {
    expect(resolveAcpPromptIntent(text, 'enqueue')).toMatchObject({ kind: 'task_instruction', userNoteSource, action });
  });
});
