import { describe, expect, it } from 'vitest';
import { assertStrictStructuredOutputSchema, validateStructuredOutputAgainstSchema } from '../core/workflow/engine/structured-output-schema-validator.js';
import { getManagerOutputSchema, parseManagerResponse } from '../features/manager/turnResponse.js';
import type { AgentResponse } from '../core/models/response.js';

const summary = { objective: 'CSV Output', outOfScope: ['JSON Output'],
  acceptanceCriteria: ['CSV Get'], constraints: ['git commit Forbidden'] };
function response(value: unknown, content?: string): AgentResponse {
  return { persona: 'manager', status: 'done', timestamp: new Date(),
    content: content ?? JSON.stringify(value), structuredOutput: value as AgentResponse['structuredOutput'] };
}
const parse = (value: unknown, provider: 'mock' | 'codex', content?: string) => parseManagerResponse(response(value, content), provider);

describe.each(['mock', 'codex'] as const)('manager response normalization with %s', (provider) => {
  it.each(['That’s a normal answer.', '[Progress] We will continue to investigate.', '  \n[Progress] We will continue to investigate.\n\t ',
    '  \n We will continue to consult.\n We will confirm the following.\t ', 'Contact Us\n> ' + JSON.stringify(summary)])(
    'preserves plain content without inventing an approval target: %j', (content) => {
      expect(parseManagerResponse(response(undefined, content), provider)).toEqual({ message: content, summary: null });
    });

  it('accepts a JSON content response and its complete summary', () => {
    expect(parse(undefined, provider, JSON.stringify({ message: 'Confirm', summary }))).toEqual({ message: 'Confirm', summary });
  });

  it.each(['{"message":"Broken JSON","summary":null,}', ' \n{"message":"No closed brackets"', '[{"message":"No closed brackets"}',
    '[]', '[ \n ]', '[{"message":"Confirm","summary":null}]', '["Confirm"]', '[0]', '[-1]', '[true]', '[false]', '[null]', '[[]]', '[', '[ \n',
    '{}', '{"message":"summary Not available"}', JSON.stringify({ message: 'Unauthorized abstraction', summary: { ...summary, acceptanceCriteria: [] } })])(
    'rejects malformed or schema-invalid content: %s', (content) => {
      expect(() => parse(undefined, provider, content)).toThrow();
    });

  it.each(['Normal writing', '[Progress] We will continue to investigate.', '{broken JSON'])('prioritizes structured output over %s', (content) => {
    expect(parse({ message: 'Structurally structured ceramics', summary }, provider, content)).toEqual({ message: 'Structurally structured ceramics', summary });
  });

  it.each([{}, { message: 'Unauthorized abstraction', summary: { ...summary, objective: '' } }])(
    'rejects invalid structured output without falling back to valid content: %j', (invalid) => {
      expect(() => parse(invalid, provider, JSON.stringify({ message: 'Confirm', summary }))).toThrow();
      expect(() => parse(invalid, provider, '[Progress] We will continue to investigate.')).toThrow();
    });

  it.each(['structuredOutput', 'content'] as const)('preserves safe array values and branches from %s', (format) => {
    const safe = { ...summary, objective: 'CSV\n Name\t Value', outOfScope: ['CSV', 'CSV; Notification', 'CSV","Notification', 'CSV', 'CSV'],
      acceptanceCriteria: ['CSV\n Notification\n Delivery', 'Next'], startBranch: 'release', integrationBranch: 'main' };
    const value = { message: '\u001b[31m Answer\u001b[0m', summary: safe };
    const parsed = format === 'content' ? parse(undefined, provider, JSON.stringify(value)) : parse(value, provider);
    expect(parsed).toEqual(value);
  });

  it.each(['structuredOutput', 'content'] as const)('rejects unsafe summaries from %s without modifying their strings', (format) => {
    for (const invalid of [
      { ...summary, objective: 'CSV\u0000 Output' }, { ...summary, objective: '\u001b[31mCSV Output\u001b[0m' },
      { ...summary, objective: 'CSV\u001b]0;title\u0007 Output' }, { ...summary, objective: 'CSV\u0085 Output' },
      { ...summary, outOfScope: ['JSON Output', 'Notification\u0007'] }, { ...summary, acceptanceCriteria: ['CSV Get', 'Name\u001b['] },
      { ...summary, startBranch: 'release\u0085' }, { ...summary, integrationBranch: 'main\u0085' },
    ]) {
      const value = { message: 'Confirm', summary: invalid };
      expect(() => format === 'content' ? parse(undefined, provider, JSON.stringify(value)) : parse(value, provider)).toThrow();
    }
  });

  it.each([7, 9])('preserves every one of %i large constraints', (count) => {
    const value = { message: 'Confirm', summary: { ...summary,
      constraints: Array.from({ length: count }, (_, index) => String(index).padEnd(128 * 1024, 'a')) } };
    expect(parse(value, provider)).toEqual(value);
    expect(parse(undefined, provider, JSON.stringify(value))).toEqual(value);
  });
});

it('uses a strict Codex schema requiring a nullable title, branches and repository', () => {
  const schema = getManagerOutputSchema('codex');
  expect(() => assertStrictStructuredOutputSchema(schema)).not.toThrow();
  const wire = { ...summary, title: null, repositoryDirectory: null, startBranch: null, integrationBranch: null, specifications: null };
  expect(() => validateStructuredOutputAgainstSchema({ message: 'Confirm', summary: wire }, schema)).not.toThrow();
  expect(() => validateStructuredOutputAgainstSchema({ message: 'Counsel', summary: null }, schema)).not.toThrow();
  for (const branch of ['title', 'repositoryDirectory', 'startBranch', 'integrationBranch'] as const) {
    const missing: Record<string, unknown> = { ...wire }; delete missing[branch];
    expect(() => validateStructuredOutputAgainstSchema({ message: 'Confirm', summary: missing }, schema)).toThrow();
    expect(() => validateStructuredOutputAgainstSchema({ message: 'Confirm', summary: { ...wire, [branch]: 'release' } }, schema)).not.toThrow();
  }
});

describe.each(['structuredOutput', 'content'] as const)('Codex summaries from %s', (format) => {
  it.each([
    { branches: { title: null, repositoryDirectory: null, startBranch: null, integrationBranch: null }, expected: {} },
    { branches: { title: 'CSV Export' }, expected: { title: 'CSV Export' } },
    { branches: { startBranch: null, integrationBranch: 'release' }, expected: { integrationBranch: 'release' } },
    { branches: { startBranch: 'release', integrationBranch: null }, expected: { startBranch: 'release' } },
    { branches: { startBranch: 'null', integrationBranch: 'main' }, expected: { startBranch: 'null', integrationBranch: 'main' } },
    { branches: {}, expected: {} },
  ])('normalizes only null optional fields: $branches', ({ branches, expected }) => {
    const value = { message: 'Confirm', summary: { ...summary, ...branches } };
    const parsed = format === 'content' ? parse(undefined, 'codex', JSON.stringify(value)) : parse(value, 'codex');
    expect(parsed.summary).toEqual({ ...summary, ...expected });
  });

  it.each([
    { objective: null }, { objective: '' }, { objective: '   ' }, { objective: 'a'.repeat(128 * 1024 + 1) },
    { title: 'one\ntwo' }, { acceptanceCriteria: [] }, { objective: 'CSV\u0000 Output' }, { integrationBranch: 'bad branch' }, { unexpected: 'value' },
  ])('retains validation after null normalization: %j', (invalid) => {
    const value = { message: 'Confirm', summary: { ...summary, repositoryDirectory: null, startBranch: null, integrationBranch: null, ...invalid } };
    expect(() => format === 'content' ? parse(undefined, 'codex', JSON.stringify(value)) : parse(value, 'codex')).toThrow();
  });
});

it.each(['claude', 'claude-sdk'] as const)('preserves optional branches and validation in the %s provider schema', (provider) => {
  const schema = getManagerOutputSchema(provider);
  expect(schema).not.toHaveProperty('$schema');
  expect(schema).toMatchObject({ properties: { message: { minLength: 1 } } });
  for (const optional of [{}, { startBranch: 'release', integrationBranch: 'main' }]) {
    expect(() => validateStructuredOutputAgainstSchema({ message: 'Confirm', summary: { ...summary, ...optional } }, schema)).not.toThrow();
  }
  for (const value of [
    { message: '', summary }, { message: 'Confirm', summary: { ...summary, acceptanceCriteria: [] } },
    { message: 'Confirm', summary: { ...summary, repositoryDirectory: null, startBranch: null, integrationBranch: null } },
    { message: 'Confirm', summary: { ...summary, objective: 'a'.repeat(128 * 1024 + 1) } },
  ]) expect(() => validateStructuredOutputAgainstSchema(value, schema)).toThrow();
});


it.each(['mock', 'codex'] as const)('preserves goal specification bodies with %s', (provider) => {
  const specifications = { gherkin: 'Feature: Export\n  Scenario: CSV', quint: 'module export {}', alloy: 'sig Export {}' };
  expect(parse({ message: 'proposal', summary: { ...summary, specifications } }, provider).summary?.specifications).toEqual(specifications);
  expect(() => parse({ message: 'proposal', summary: { ...summary, specifications: { quint: '\x1b[31munsafe' } } }, provider)).toThrow();
});
it('normalizes nullable Codex specification fields and validates the strict output schema', () => {
  const value = { message: 'proposal', summary: { ...summary, title: null, repositoryDirectory: null, startBranch: null, integrationBranch: null,
    specifications: { gherkin: 'Feature: Export', quint: null, alloy: null } } };
  expect(() => validateStructuredOutputAgainstSchema(value, getManagerOutputSchema('codex'))).not.toThrow();
  expect(parse(value, 'codex').summary?.specifications).toEqual({ gherkin: 'Feature: Export' });
  expect(parse({ ...value, summary: { ...value.summary, specifications: null } }, 'codex').summary).not.toHaveProperty('specifications');
});
