import { describe, it, expect } from 'vitest';
import { parseParts } from '../core/workflow/engine/task-decomposer.js';

describe('parseParts', () => {
  it('Pass the last json code block', () => {
    const content = [
      'Description',
      '```json',
      '[{"id":"old","title":"old","instruction":"old"}]',
      '```',
      'Final plan',
      '```json',
      '[{"id":"a","title":"A","instruction":"Do A"},{"id":"b","title":"B","instruction":"Do B"}]',
      '```',
    ].join('\n');

    const result = parseParts(content, 3);

    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({
      id: 'a',
      title: 'A',
      instruction: 'Do A',
    });
    expect(result[1]).toEqual({
      id: 'b',
      title: 'B',
      instruction: 'Do B',
    });
  });

  it('Error if there is no json block', () => {
    expect(() => parseParts('no json', 3)).toThrow(
      'Team leader output must include a ```json ... ``` block',
    );
  });

  it('Error when crossing initial_max_parts', () => {
    const content = '```json\n[{"id":"a","title":"A","instruction":"Do A"},{"id":"b","title":"B","instruction":"Do B"}]\n```';

    expect(() => parseParts(content, 1)).toThrow(
      'Team leader produced too many initial parts: 2 > initial_max_parts 1',
    );
  });

  it('?php $a = $a = $b = $b; $b = $b = $b; $b = $b = $b; $b = $b = $b; $b = $b = $b; $b = $b = $b; $b = $b; $b = $b = $b = $b; $b = $b = $b; $b = $b; $b = $b = $b = $b; $b = $b = $b = $bc; $b = $b = $b = $bc; $b = $bc; $b = $b = $bar; $b = $b = $b; $b = $b = $bc = $b = $b = $bbbc = $b = $b = $b = $b = $bb = $b = $b; $bbbc = $bc = $b = $b = $b = $b = $b = $bbbbb; $b; $b; $b; $b; $b = $b = $bbbbb', () => {
    const entries = Array.from(
      { length: 25 },
      (_, index) => ({ id: `p${index + 1}`, title: `P${index + 1}`, instruction: 'Do it' }),
    );
    const content = `\`\`\`json\n${JSON.stringify(entries)}\n\`\`\``;

    expect(parseParts(content)).toHaveLength(25);
  });

  it('Error if the required field is missing', () => {
    const content = '```json\n[{"id":"a","title":"A"}]\n```';

    expect(() => parseParts(content, 3)).toThrow(
      'Part[0] "instruction" must be a non-empty string',
    );
  });

  it('Error if json block is not an array', () => {
    const content = '```json\n{"not":"array"}\n```';

    expect(() => parseParts(content, 3)).toThrow(
      'Team leader JSON must be an array',
    );
  });

  it('Error for empty array', () => {
    const content = '```json\n[]\n```';

    expect(() => parseParts(content, 3)).toThrow(
      'Team leader JSON must contain at least one part',
    );
  });

  it('Error if you have duplicate past id', () => {
    const content = [
      '```json',
      '[{"id":"dup","title":"A","instruction":"Do A"},{"id":"dup","title":"B","instruction":"Do B"}]',
      '```',
    ].join('\n');

    expect(() => parseParts(content, 3)).toThrow('Duplicate part id: dup');
  });

  it('A reserved part id for timeout connection is an error', () => {
    const content = [
      '```json',
      '[{"id":"timeout-continuation-2","title":"A","instruction":"Do A"}]',
      '```',
    ].join('\n');

    expect(() => parseParts(content, 3)).toThrow(
      'Part[0] "id" uses reserved timeout continuation prefix: timeout-continuation-2',
    );
  });

  it('Error if part contains timeout_ms', () => {
    const content = '```json\n[{"id":"a","title":"A","instruction":"Do A","timeout_ms":1200}]\n```';

    expect(() => parseParts(content, 3)).toThrow(
      'Part[0] "timeout_ms" is not supported; use team_leader.timeout_ms instead',
    );
  });
});
