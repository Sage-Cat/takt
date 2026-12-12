import { describe, expect, it } from 'vitest';
import {
  formatRunReportSummary,
  summarizeRunReports,
} from '../features/tasks/list/runReportSummary.js';

function supervisorValidation(
  requirement: string,
  status = 'Fulfilled',
  findingStatus = 'Unresolved',
  gate?: string,
): string {
  return [
    '## Requirements Fulfillment Check',
    '| # | Requirement | Source | Status | Evidence |',
    '|---|---|---|---|---|',
    `| 1 | ${requirement} | order.md | ${status} | executed |`,
    '## Re-evaluation of Prior Findings',
    '| Finding | Resolution Status | Evidence |',
    '|---|---|---|',
    `| finding-for-${requirement} | ${findingStatus} | observed |`,
    '## Reason the Decision Cannot Be Made (when BLOCKED)',
    ...(gate ? [`- ${gate}`] : []),
  ].join('\n');
}

describe('run report summary', () => {
  it('extracts requirement, finding, and gate data from a report table', () => {
    const requirement = 'dynamic requirement';
    const gate = 'npm run verify-dynamic';
    const summary = summarizeRunReports([{
      filename: 'supervisor-validation.md',
      content: supervisorValidation(requirement, 'Fulfilled', 'Unresolved', gate),
    }]);

    expect(summary).toEqual({
      fulfilledRequirements: [requirement],
      unresolvedFindingCount: 1,
      reviewHistory: [`| finding-for-${requirement} | Unresolved | observed |`],
      unverifiedGates: [`- ${gate}`],
    });
  });

  it('extracts review-decision requirement status and history', () => {
    const requirement = 'reviewed requirement';
    const history = 'review-run-7';
    const summary = summarizeRunReports([{
      filename: 'subworkflows/iteration-7--step-peer-review/review-resolution.md',
      content: [
        '## Requirement Decision Grounds',
        '| Subject | Status | Grounds |',
        '|---|---|---|',
        `| ${requirement} | satisfied | verified |`,
        '## Finding Dispositions',
        '| Finding ID / Source | Disposition | Basis |',
        '|---|---|---|',
        '| finding-1 | actionable | direct criterion |',
        '## Re-evaluation of Prior Findings',
        `- ${history}`,
      ].join('\n'),
    }]);

    expect(summary?.fulfilledRequirements).toEqual([requirement]);
    expect(summary?.unresolvedFindingCount).toBe(1);
    expect(summary?.reviewHistory).toEqual([`- ${history}`]);
  });

  it('extracts the natural-language review decision contract', () => {
    const summary = summarizeRunReports([{
      filename: 'review-resolution.md',
      content: [
        '## \u8981\u4ef6\u3068\u306e\u7167\u5408',
        '| \u5bfe\u8c61 | \u72b6\u614b | \u6839\u62e0 |',
        '|---|---|---|',
        '| \u8a2d\u5b9a\u5024\u3092\u6b63\u898f\u5316\u3059\u308b | \u5145\u8db3 | src/config.ts:10 |',
        '## \u6307\u6458\u3054\u3068\u306e\u5224\u65ad',
        '| finding ID / \u51fa\u5178 | \u6280\u8853\u7684\u306a\u78ba\u8a8d\u7d50\u679c | \u4eca\u56de\u306e\u6271\u3044 | \u5bfe\u5fdc\u3059\u308b\u554f\u984cID | \u7406\u7531\u3068\u6839\u62e0 |',
        '|---|---|---|---|---|',
        '| CONFIG-1 | \u78ba\u8a8d\u6e08\u307f | \u4fee\u6b63\u3059\u308b | config-normalization | src/config.ts:10 |',
      ].join('\n'),
    }]);

    expect(summary?.fulfilledRequirements).toEqual(['\u8a2d\u5b9a\u5024\u3092\u6b63\u898f\u5316\u3059\u308b']);
    expect(summary?.unresolvedFindingCount).toBe(1);
  });

  it.each([
    {
      language: 'ja',
      result: '\u7d50\u679c: \u4fee\u6b63\u5bfe\u8c61\u3042\u308a',
      decision: '\u5224\u5b9a\u306e\u8981\u7d04',
      inherited: '\u5f15\u304d\u7d99\u3044\u3060\u554f\u984c\u306e\u72b6\u614b',
      inheritedHeader: '| \u554f\u984cID | \u5143\u306e\u53d7\u5165\u6761\u4ef6 | \u73fe\u5728\u306e\u72b6\u614b | \u63a1\u7528\u3057\u305f\u78ba\u8a8d\u7d50\u679c\u3068\u5bfe\u8c61\u30b3\u30fc\u30c9\u72b6\u614b | \u89e3\u6d88\u72b6\u614b\u306e\u5224\u5b9a\u306b\u6b8b\u308b\u78ba\u8a8d\u30fb\u77db\u76fe |',
      inheritedRow: '| CONFIG-OLD | \u8a2d\u5b9a\u306e\u4e92\u63db\u6027 | \u89e3\u6d88\u6e08\u307f | verify.md \u306e\u30b3\u30fc\u30c9\u72b6\u614b\u3067\u78ba\u8a8d | \u306a\u3057 |',
      repairs: '\u4fee\u6b63\u3059\u308b\u554f\u984c',
      repairsHeader: '| \u554f\u984cID | \u95a2\u4fc2\u3059\u308b\u6307\u6458 | \u7834\u3089\u308c\u308b\u6761\u4ef6 | \u539f\u56e0 | \u95a2\u4fc2\u3059\u308b\u7d4c\u8def | \u6839\u62e0 | \u53d7\u5165\u6761\u4ef6 | \u4fee\u6b63\u7bc4\u56f2 |',
      references: '\u56fa\u5b9a\u7248\u306e\u53c2\u7167\u5148',
      referencesHeader: '| \u554f\u984cID | \u5b9f\u884c\u8b58\u5225\u3068\u9806\u5e8f | \u8a08\u753b\u30fb\u4fee\u6b63\u30fb\u691c\u8a3c\u306e\u53c2\u7167\u5148 | \u6b20\u843d\u30fb\u672a\u5b8c\u4e86 |',
      findings: '\u6307\u6458\u3054\u3068\u306e\u5224\u65ad',
      findingsHeader: '| finding ID / \u51fa\u5178 | \u6280\u8853\u7684\u306a\u78ba\u8a8d\u7d50\u679c | \u4eca\u56de\u306e\u6271\u3044 | \u5bfe\u5fdc\u3059\u308b\u554f\u984cID | \u7406\u7531\u3068\u6839\u62e0 |',
      treatments: ['\u4fee\u6b63\u3059\u308b', '\u540c\u3058\u554f\u984c\u3078\u7d71\u5408', '\u5916\u90e8\u78ba\u8a8d\u5f85\u3061', '\u74b0\u5883\u4e0a\u78ba\u8a8d\u4e0d\u80fd', '\u6301\u3061\u8d8a\u3059', '\u4eca\u56de\u306e\u4fee\u6b63\u5bfe\u8c61\u306b\u3059\u308b', '\u6839\u62e0\u306a\u3057'],
      external: '\u5916\u90e8\u78ba\u8a8d\u5f85\u3061',
      externalHeader: '| \u554f\u984cID | \u672a\u78ba\u8a8d\u306e\u53d7\u5165\u6761\u4ef6 | \u8981\u6c42\u4e0a\u306e\u6839\u62e0 | \u3053\u306e\u74b0\u5883\u3067\u5b8c\u4e86\u3057\u305f\u4fee\u6b63\u3068\u691c\u8a3c\uff08\u5bfe\u8c61\u306e\u30b3\u30fc\u30c9\u72b6\u614b\u3092\u542b\u3080\uff09 | \u78ba\u8a8d\u5148\u3068\u65b9\u6cd5 | \u78ba\u5b9a\u306b\u5fc5\u8981\u306a\u8a3c\u62e0 |',
      environment: '\u74b0\u5883\u4e0a\u78ba\u8a8d\u4e0d\u80fd',
      environmentHeader: '| \u6307\u6458ID / \u51fa\u5178 | \u672a\u78ba\u8a8d\u306e\u6761\u4ef6 | \u3053\u306e\u74b0\u5883\u3067\u78ba\u8a8d\u3067\u304d\u306a\u3044\u7406\u7531 | \u78ba\u5b9a\u306b\u5fc5\u8981\u306a\u8a3c\u62e0 |',
      premises: '\u672a\u89e3\u6c7a\u306e\u524d\u63d0',
      premisesHeader: '| \u6307\u6458ID / \u51fa\u5178 | \u78ba\u8a8d\u6e08\u307f\u306e\u4e8b\u5b9f | \u63a1\u5426\u30fb\u53d7\u5165\u6761\u4ef6\u3092\u6c7a\u3081\u308b\u305f\u3081\u306e\u672a\u78ba\u5b9a\u4e8b\u9805 | \u6b21\u306b\u5fc5\u8981\u306a\u78ba\u8a8d\u30fb\u5224\u65ad | \u6e21\u3057\u5148 |',
    },
    {
      language: 'en',
      result: 'Result: Problems require repair',
      decision: 'Decision Summary',
      inherited: 'Inherited Problem Status',
      inheritedHeader: '| Problem ID | Original Acceptance Criteria | Current Status | Adopted Results and Target Code State | Checks or Conflicts Remaining to Determine Resolution Status |',
      inheritedRow: '| CONFIG-OLD | Configuration compatibility | Resolved | verify.md for target code state | None |',
      repairs: 'Problems to Repair',
      repairsHeader: '| Problem ID | Related Findings | Violated Condition | Cause | Relevant Paths | Evidence | Acceptance Criteria | Repair Boundary |',
      references: 'Fixed-Version References',
      referencesHeader: '| Problem ID | Execution Identity and Order | Plan, Repair, and Verification References | Missing or Incomplete Records |',
      findings: 'Decision for Each Finding',
      findingsHeader: '| Finding ID / Source | Technical Check | Treatment in This Task | Problem ID | Reason and Evidence |',
      treatments: ['Repair', 'Merge into same problem', 'Awaiting external confirmation', 'Cannot verify in this environment', 'Carry forward', 'Repair in this round', 'Unsupported'],
      external: 'Awaiting External Confirmation',
      externalHeader: '| Problem ID | Unverified Acceptance Criterion | Requirement Basis | Repairs and Verification Completed in This Environment (Including Target Code State) | Where and How to Confirm | Evidence Needed to Decide |',
      environment: 'Cannot Verify in This Environment',
      environmentHeader: '| Finding ID / Source | Unverified Condition | Why It Cannot Be Verified in This Environment | Evidence Needed to Decide |',
      premises: 'Unresolved Premises',
      premisesHeader: '| Finding ID / Source | Established Facts | Undecided Matter Needed to Determine Acceptance or Acceptance Criteria | Next Check or Decision Needed | Recipient |',
    },
  ])('summarizes the current $language review-decision contract without a requirement table', (contract) => {
    const repairRow = '| CONFIG-NEW | CODE-1, CODE-2 | normalization | missing conversion | config.ts | config.ts:10 | normalized input | parser |';
    const referenceRow = '| CONFIG-OLD | run-1 | iteration-1/verify.md | none |';
    const externalRow = '| CONFIG-EXT | production response | order.md | local check passed | production | response log |';
    const environmentRow = '| ENV-1 / testing-review.md | browser behavior | no browser available | browser trace |';
    const premiseRow = '| PLAN-1 / coding-review.md | current default | required compatibility | confirm requirement | repair planning |';
    const content = [
      `## ${contract.result}`,
      `## ${contract.decision}`,
      'reviewed coding-review.md',
      `## ${contract.inherited}`,
      contract.inheritedHeader,
      '|---|---|---|---|---|',
      contract.inheritedRow,
      `## ${contract.repairs}`,
      contract.repairsHeader,
      '|---|---|---|---|---|---|---|---|',
      repairRow,
      `## ${contract.references}`,
      contract.referencesHeader,
      '|---|---|---|---|',
      referenceRow,
      `## ${contract.findings}`,
      contract.findingsHeader,
      '|---|---|---|---|---|',
      ...contract.treatments.map((treatment, index) => `| CODE-${index} | confirmed | ${treatment} | CONFIG-NEW | evidence |`),
      `## ${contract.external}`,
      contract.externalHeader,
      '|---|---|---|---|---|---|',
      externalRow,
      `## ${contract.environment}`,
      contract.environmentHeader,
      '|---|---|---|---|',
      environmentRow,
      `## ${contract.premises}`,
      contract.premisesHeader,
      '|---|---|---|---|---|',
      premiseRow,
    ].join('\n');

    const summary = summarizeRunReports([{ filename: 'review-resolution.md', content }]);

    expect(summary).toEqual({
      fulfilledRequirements: [],
      unresolvedFindingCount: 5,
      reviewHistory: [contract.result, 'reviewed coding-review.md', contract.inheritedRow, repairRow, referenceRow],
      unverifiedGates: [externalRow, environmentRow, premiseRow],
    });
    const formatted = formatRunReportSummary(summary!);
    for (const value of [contract.result, contract.inheritedRow, repairRow, referenceRow, externalRow, environmentRow, premiseRow]) {
      expect(formatted).toContain(value);
    }
  });

  it.each([
    ['\u7d50\u679c: \u4fee\u6b63\u5bfe\u8c61\u306a\u3057', '\u5f15\u304d\u7d99\u3044\u3060\u554f\u984c\u306e\u72b6\u614b', '\u6307\u6458\u3054\u3068\u306e\u5224\u65ad', '| finding ID / \u51fa\u5178 | \u6280\u8853\u7684\u306a\u78ba\u8a8d\u7d50\u679c | \u4eca\u56de\u306e\u6271\u3044 | \u5bfe\u5fdc\u3059\u308b\u554f\u984cID | \u7406\u7531\u3068\u6839\u62e0 |', '\u78ba\u8a8d\u5f8c\u306f\u554f\u984c\u306a\u3057'],
    ['Result: No problems require repair', 'Inherited Problem Status', 'Decision for Each Finding', '| Finding ID / Source | Technical Check | Treatment in This Task | Problem ID | Reason and Evidence |', 'No issue after verification'],
  ])('reads %s with no inherited problems or repairs', (result, inherited, findings, header, treatment) => {
    const summary = summarizeRunReports([{
      filename: 'review-resolution.md',
      content: [
        `## ${result}`,
        `## ${inherited}`,
        '- none',
        `## ${findings}`,
        header,
        '|---|---|---|---|---|',
        `| CODE-1 | confirmed | ${treatment} | none | config.ts:10 |`,
      ].join('\n'),
    }]);

    expect(summary).toEqual({
      fulfilledRequirements: [],
      unresolvedFindingCount: 0,
      reviewHistory: [result, '- none'],
      unverifiedGates: [],
    });
  });

  it.each([
    ['\u6307\u6458\u3054\u3068\u306e\u5224\u65ad', '| finding ID / \u51fa\u5178 | \u6280\u8853\u7684\u306a\u78ba\u8a8d\u7d50\u679c | \u4eca\u56de\u306e\u6271\u3044 | \u5bfe\u5fdc\u3059\u308b\u554f\u984cID | \u7406\u7531\u3068\u6839\u62e0 |', '\u6301\u3061\u8d8a\u3059'],
    ['Decision for Each Finding', '| Finding ID / Source | Technical Check | Treatment in This Task | Problem ID | Reason and Evidence |', 'Carry forward'],
  ])('does not count %s carry-forward notes as unresolved findings', (findings, header, treatment) => {
    const summary = summarizeRunReports([{
      filename: 'review-resolution.md',
      content: [
        `## ${findings}`,
        header,
        '|---|---|---|---|---|',
        `| PLAN-1 / plan.md | \u672a\u78ba\u8a8d | ${treatment} | none | \u6b21\u306e\u5de5\u7a0b\u3067\u6271\u3046\u7559\u610f\u70b9 |`,
      ].join('\n'),
    }]);

    expect(summary?.unresolvedFindingCount).toBe(0);
  });

  it.each([
    ['\u8981\u4ef6\u5145\u8db3\u30c1\u30a7\u30c3\u30af', '| # | \u8981\u4ef6 | \u51fa\u5178 | \u72b6\u614b | \u6839\u62e0 |', '\u5145\u8db3', '\u74b0\u5883\u4e0a\u78ba\u8a8d\u4e0d\u80fd', '| \u6307\u6458ID / \u51fa\u5178 | \u672a\u78ba\u8a8d\u306e\u6761\u4ef6 | \u3053\u306e\u74b0\u5883\u3067\u78ba\u8a8d\u3067\u304d\u306a\u3044\u7406\u7531 | \u78ba\u5b9a\u306b\u5fc5\u8981\u306a\u8a3c\u62e0 |'],
    ['Requirements Fulfillment Check', '| # | Requirement | Source | Status | Evidence |', 'Fulfilled', 'Cannot Verify in This Environment', '| Finding ID / Source | Unverified Condition | Why It Cannot Be Verified in This Environment | Evidence Needed to Decide |'],
  ])('preserves %s environmental verification limits even when approved', (requirements, header, status, environment, environmentHeader) => {
    const row = '| ENV-1 / testing-review.md | target code state | environment unavailable | external observation |';
    const summary = summarizeRunReports([{
      filename: 'supervisor-validation.md',
      content: [
        '## Result: APPROVE',
        `## ${requirements}`,
        header,
        '|---|---|---|---|---|',
        `| 1 | normalization | order.md | ${status} | config.ts:10 |`,
        `## ${environment}`,
        environmentHeader,
        '|---|---|---|---|',
        row,
      ].join('\n'),
    }]);

    expect(summary?.fulfilledRequirements).toEqual(['normalization']);
    expect(summary?.unresolvedFindingCount).toBe(0);
    expect(summary?.unverifiedGates).toEqual([row]);
    expect(formatRunReportSummary(summary!)).toContain(row);
  });

  it.each([
    ['\u540c\u3058\u554f\u984c\u3078\u7d71\u5408', '\u540c\u3058\u554f\u984c\u3078\u7d71\u5408'],
    ['\u74b0\u5883\u4e0a\u78ba\u8a8d\u4e0d\u80fd', '\u74b0\u5883\u4e0a\u78ba\u8a8d\u4e0d\u80fd'],
    ['Merge into same problem', 'Merge into same problem'],
    ['Cannot verify in this environment', 'Cannot verify in this environment'],
  ])('counts %s as unresolved in a natural-language decision', (_label, treatment) => {
    const summary = summarizeRunReports([{
      filename: 'review-resolution.md',
      content: [
        '## \u8981\u4ef6\u3068\u306e\u7167\u5408',
        '| \u5bfe\u8c61 | \u72b6\u614b | \u6839\u62e0 |',
        '|---|---|---|',
        '| \u8a2d\u5b9a\u5024\u3092\u6b63\u898f\u5316\u3059\u308b | \u5145\u8db3 | src/config.ts:10 |',
        '## \u6307\u6458\u3054\u3068\u306e\u5224\u65ad',
        '| finding ID / \u51fa\u5178 | \u6280\u8853\u7684\u306a\u78ba\u8a8d\u7d50\u679c | \u4eca\u56de\u306e\u6271\u3044 | \u5bfe\u5fdc\u3059\u308b\u554f\u984cID | \u7406\u7531\u3068\u6839\u62e0 |',
        '|---|---|---|---|---|',
        `| CONFIG-1 | \u672a\u78ba\u8a8d | ${treatment} | config-normalization | \u6839\u62e0 |`,
      ].join('\n'),
    }]);

    expect(summary?.unresolvedFindingCount).toBe(1);
  });

  it('selects the latest report occurrence instead of an older report', () => {
    const summary = summarizeRunReports([
      {
        filename: 'subworkflows/iteration-2--step-final-gate/supervisor-validation.md',
        content: supervisorValidation('old requirement'),
      },
      {
        filename: 'subworkflows/iteration-10--step-final-gate/supervisor-validation.md',
        content: supervisorValidation('latest requirement'),
      },
    ]);

    expect(summary?.fulfilledRequirements).toEqual(['latest requirement']);
  });

  it('does not interpret headings or gates inside Markdown fences as report sections', () => {
    const summary = summarizeRunReports([{
      filename: 'supervisor-validation.md',
      content: [
        '## Requirements Fulfillment Check',
        '| # | Requirement | Source | Status | Evidence |',
        '|---|---|---|---|---|',
        '| 1 | visible requirement | order.md | Fulfilled | executed |',
        '```markdown',
        '## Reason the Decision Cannot Be Made (when BLOCKED)',
        '- hidden gate',
        '```',
      ].join('\n'),
    }]);

    expect(summary?.fulfilledRequirements).toEqual(['visible requirement']);
    expect(summary?.unverifiedGates).toEqual([]);
  });

  it('does not create a summary from an unknown report shape', () => {
    expect(summarizeRunReports([{
      filename: 'review-resolution.md',
      content: '# unrelated report\n\n## Notes\n- arbitrary text',
    }])).toBeNull();
    expect(summarizeRunReports([])).toBeNull();
  });

  it('formats extracted values for downstream consumers', () => {
    const summary = summarizeRunReports([{
      filename: 'supervisor-validation.md',
      content: supervisorValidation('formatted requirement', 'Fulfilled', 'none', 'gate-for-output'),
    }]);
    expect(summary).not.toBeNull();

    const formatted = formatRunReportSummary(summary!);
    expect(formatted).toContain('formatted requirement');
    expect(formatted).toContain('gate-for-output');
    expect(formatted).toBeTypeOf('string');
    expect(formatted.length).toBeGreaterThan(0);
  });
});
