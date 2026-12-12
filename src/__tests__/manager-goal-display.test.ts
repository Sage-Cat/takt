import { describe, expect, it } from 'vitest';
import { formatGoalName, formatInquirySummary, formatPendingQuestion } from '../features/manager/goalDisplay.js';
import { getLabel } from '../shared/i18n/index.js';

describe('manager goal names', () => {
  it('masks a title credential before truncating it to fit the terminal', () => {
    const password = 'verysecretpassword-fixture';
    const title = `https://u:${password}@example.com`;
    const name = formatGoalName('An unrelated objective', title);
    expect(name).toContain('[REDACTED]');
    for (const fragment of ['verysecret', 'password-fixture']) expect(name).not.toContain(fragment);
  });

  it('normalizes line breaks and repeated whitespace before shortening', () => {
    expect(formatGoalName('  \u9867\u5BA2\r\u51FA\u529B\r\n\u3092\n \u6539\u5584\t  \u3059\u308B  ')).toBe('\u9867\u5BA2 \u51FA\u529B \u3092 \u6539\u5584 \u3059\u308B');
  });

  it.each(['', ' \t\r\n ', '\x1b[31m\x1b[0m'])('shows the same visible empty name for %j', (objective) => {
    expect(formatGoalName(objective)).toBe('—');
  });

  it.each([23, 24, 25])('limits a double-width goal name of %i graphemes including the ellipsis', (length) => {
    const objective = '\u76EE'.repeat(length);
    expect(formatGoalName(objective)).toBe(length <= 24 ? objective : '\u76EE'.repeat(23) + '…');
  });

  it.each(['e\u0301', '👩‍💻'])('keeps %s graphemes intact when shortening', (grapheme) => {
    expect(formatGoalName(grapheme.repeat(25))).toBe(grapheme.repeat(23) + '…');
  });

  it('produces the same name on repeated calls and equivalent whitespace', () => {
    const expected = formatGoalName('\u540C\u3058\u76EE\u7684\u306E\u8868\u793A\u3092\u3059\u3079\u3066\u306E\u4E00\u89A7\u3067\u7D71\u4E00\u3059\u308B\u305F\u3081\u306E\u9577\u3044\u8AAC\u660E');
    expect(formatGoalName('\u540C\u3058\u76EE\u7684\u306E\u8868\u793A\u3092\u3059\u3079\u3066\u306E\u4E00\u89A7\u3067\u7D71\u4E00\u3059\u308B\u305F\u3081\u306E\u9577\u3044\u8AAC\u660E')).toBe(expected);
    expect(formatGoalName('  \u540C\u3058\u76EE\u7684\u306E\u8868\u793A\u3092\u3059\u3079\u3066\u306E\u4E00\u89A7\u3067\u7D71\u4E00\u3059\u308B\u305F\u3081\u306E\u9577\u3044\u8AAC\u660E\n')).toBe(expected);
  });

  it('removes terminal control sequences before applying the name limit', () => {
    expect(formatGoalName('\x1b[31m\u9867\u5BA2\x1b[0m\r\n\u51FA\u529B\x07')).toBe('\u9867\u5BA2 \u51FA\u529B');
  });
});

describe('manager inquiry summaries', () => {
  it.each(['ja', 'en'] as const)('identifies a standalone operation request without inventing a goal in %s', (lang) => {
    const row = formatPendingQuestion({ goalId: null, owner: { kind: 'repository', repositoryDirectory: '/projects/standalone-tools' },
      question: { id: '641a27cb-8468-4e9b-ace2-bf5bf516e349', kind: 'operation_request', recipient: 'human', status: 'pending', body: 'Write output' } }, lang);
    expect(row).toBe(`${getLabel('manager.inquiryKinds.operation_request', lang)}: Write output · 641a27cb · ${formatGoalName(getLabel('manager.inquiryNoGoal', lang))} · standalone-tools`);
  });
  it.each(['ja', 'en'] as const)('identifies a goal question and uses the common goal name and summary in %s', (lang) => {
    const objective = '\u76EE\u7684'.repeat(30);
    const body = '\u8981\u70B9\n' + '\u672C\u6587'.repeat(40);
    const row = formatPendingQuestion({
      goalId: '550e8400-e29b-41d4-a716-446655440000', repositoryDirectory: '/projects/reporting', objective,
      question: { id: '72b5af80-848e-4633-ab44-015fdd91863b', recipient: 'human', status: 'pending', kind: 'question', body },
    }, lang);
    expect(row).toBe(`${getLabel('manager.inquiryKinds.question', lang)}: ${formatInquirySummary(body)} · 72b5af80 · ${formatGoalName(objective)} · reporting`);
  });
  it('keeps the body and question ID ahead of a bounded repository name', () => {
    const row = formatPendingQuestion({
      goalId: null, owner: { kind: 'repository', repositoryDirectory: '/projects/' + '\u9577'.repeat(80) },
      question: { id: '641a27cb-8468-4e9b-ace2-bf5bf516e349', kind: 'question', recipient: 'human', status: 'pending', body: 'Choose the format' },
    }, 'en');
    expect(row).toMatch(/^Question: Choose the format · 641a27cb/u);
    expect(row).toContain('\u9577'.repeat(23) + '…');
    expect(row).not.toContain('\u9577'.repeat(24));
  });
  it('normalizes the body into a single line', () => {
    expect(formatInquirySummary('  \u4FDD\u5B58\u5148\r\n \u3092\t \u9078\u3076\n  ')).toBe('\u4FDD\u5B58\u5148 \u3092 \u9078\u3076');
  });

  it.each([39, 40, 41])('limits a body of %i graphemes including the ellipsis', (length) => {
    const body = 'e\u0301'.repeat(length);
    expect(formatInquirySummary(body)).toBe(length <= 40 ? body : 'e\u0301'.repeat(39) + '…');
  });
});
