export interface RunReportForSummary {
  readonly filename: string;
  readonly content: string;
}

export interface RunReportSummary {
  readonly fulfilledRequirements: readonly string[];
  readonly unresolvedFindingCount: number;
  readonly reviewHistory: readonly string[];
  readonly unverifiedGates: readonly string[];
}

type ReportContract = 'supervisor-validation' | 'review-decision' | 'supervisor-summary';

const REPORT_SECTION_NAMES = {
  supervisorValidationRequirements: [
    '\u8981\u4ef6\u5145\u8db3\u30c1\u30a7\u30c3\u30af',
    'Requirements Fulfillment Check',
    'Requirement Fulfillment Check',
  ],
  supervisorValidationFindings: [
    '\u524d\u6bb5 finding \u306e\u518d\u8a55\u4fa1',
    '\u524d\u6bb5\u306e\u6307\u6458\u306e\u518d\u8a55\u4fa1',
    'Re-evaluation of Prior Findings',
  ],
  reviewDecisionRequirements: [
    '\u8981\u4ef6\u306e\u5224\u5b9a\u6839\u62e0',
    '\u8981\u4ef6\u3068\u306e\u7167\u5408',
    'Requirement Decision Grounds',
    'Requirement Check',
  ],
  reviewDecisionFindings: [
    '\u6307\u6458\u3054\u3068\u306e\u88c1\u5b9a',
    '\u6307\u6458\u3054\u3068\u306e\u5224\u65ad',
    'Finding Dispositions',
    'Decision for Each Finding',
  ],
  reviewDecisionInheritedProblems: [
    '\u5f15\u304d\u7d99\u3044\u3060\u554f\u984c\u306e\u72b6\u614b',
    'Inherited Problem Status',
  ],
  reviewDecisionHistory: [
    '\u5224\u5b9a\u306e\u8981\u7d04',
    'Decision Summary',
    '\u4fee\u6b63\u3059\u308b\u554f\u984c',
    'Problems to Repair',
    '\u4fee\u6b63\u306e\u7d4c\u904e',
    'Repair History',
    '\u56fa\u5b9a\u7248\u306e\u53c2\u7167\u5148',
    'Fixed-Version References',
  ],
  supervisorSummaryRequirements: [
    '\u8981\u4ef6\u5145\u8db3',
    'Requirement Fulfillment',
  ],
  supervisorSummaryFindings: [
    '\u524d\u6bb5 finding',
    'Preceding Findings',
  ],
  reviewHistory: [
    '\u30ec\u30d3\u30e5\u30fc\u5c65\u6b74',
    'Review History',
    '\u524d\u6bb5 finding \u306e\u518d\u8a55\u4fa1',
    '\u524d\u6bb5\u306e\u6307\u6458\u306e\u518d\u8a55\u4fa1',
    'Re-evaluation of Prior Findings',
  ],
  unverified: [
    '\u5224\u5b9a\u4e0d\u80fd\u306e\u7406\u7531\uff08BLOCKED \u306e\u5834\u5408\uff09',
    '\u5224\u5b9a\u4e0d\u80fd\u306e\u7406\u7531',
    '\u5224\u5b9a\u4e0d\u80fd',
    '\u672a\u89e3\u6c7a\u306e\u524d\u63d0',
    '\u5916\u90e8\u78ba\u8a8d\u5f85\u3061',
    '\u5916\u90e8\u78ba\u8a8d\u5f85\u3061\uff08BLOCKED \u306e\u5834\u5408\uff09',
    '\u74b0\u5883\u4e0a\u78ba\u8a8d\u4e0d\u80fd',
    'Reason the Decision Cannot Be Made (when BLOCKED)',
    'Reason the Decision Cannot Be Made',
    'Unresolved Premises',
    'Awaiting External Confirmation',
    'Awaiting External Confirmation (when BLOCKED)',
    'Cannot Verify in This Environment',
  ],
} as const;

interface ReportSections {
  readonly requirements: readonly string[];
  readonly findings: readonly string[];
  readonly reviewHistory: readonly string[];
  readonly unverified: readonly string[];
}

const REPORT_SECTIONS: Record<ReportContract, ReportSections> = {
  'supervisor-validation': {
    requirements: REPORT_SECTION_NAMES.supervisorValidationRequirements,
    findings: REPORT_SECTION_NAMES.supervisorValidationFindings,
    reviewHistory: REPORT_SECTION_NAMES.reviewHistory,
    unverified: REPORT_SECTION_NAMES.unverified,
  },
  'review-decision': {
    requirements: REPORT_SECTION_NAMES.reviewDecisionRequirements,
    findings: REPORT_SECTION_NAMES.reviewDecisionFindings,
    reviewHistory: [
      ...REPORT_SECTION_NAMES.reviewHistory,
      ...REPORT_SECTION_NAMES.reviewDecisionHistory,
      ...REPORT_SECTION_NAMES.reviewDecisionInheritedProblems,
    ],
    unverified: REPORT_SECTION_NAMES.unverified,
  },
  'supervisor-summary': {
    requirements: REPORT_SECTION_NAMES.supervisorSummaryRequirements,
    findings: REPORT_SECTION_NAMES.supervisorSummaryFindings,
    reviewHistory: REPORT_SECTION_NAMES.reviewHistory,
    unverified: REPORT_SECTION_NAMES.unverified,
  },
};

const FULFILLED_STATUS = /^(?:\u5145\u8db3|fulfilled|satisfied)$/i;
const UNRESOLVED_STATUS = /(?:\u672a\u89e3\u6c7a|\u672a\u89e3\u6d88|\u672a\u78ba\u8a8d|\u672a\u5bfe\u5fdc|\u4fee\u6b63\u3059\u308b|\u4eca\u56de\u306e\u4fee\u6b63\u5bfe\u8c61\u306b\u3059\u308b|\u540c\u3058\u554f\u984c\u3078\u7d71\u5408|\u74b0\u5883\u4e0a\u78ba\u8a8d\u4e0d\u80fd|\u5916\u90e8\u78ba\u8a8d\u5f85\u3061|unresolved|open|actionable|unverified|repair|merge into same problem|cannot verify in this environment|awaiting external confirmation)/i;

interface FenceMarker {
  readonly character: '`' | '~';
  readonly length: number;
  readonly info: string;
}

function parseFenceMarker(line: string): FenceMarker | undefined {
  const match = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
  if (!match) return undefined;
  return {
    character: match[1]![0] as '`' | '~',
    length: match[1]!.length,
    info: match[2]!.trim(),
  };
}

function outsideMarkdownFence(content: string): string {
  let sourceLines = content.split(/\r?\n/);
  const firstNonEmpty = sourceLines.findIndex((line) => line.trim().length > 0);
  let lastNonEmpty = -1;
  for (let index = sourceLines.length - 1; index >= 0; index -= 1) {
    if (sourceLines[index]!.trim().length > 0) {
      lastNonEmpty = index;
      break;
    }
  }

  const wrapperOpening = firstNonEmpty === -1 ? undefined : parseFenceMarker(sourceLines[firstNonEmpty]!);
  const wrapperClosing = lastNonEmpty === -1 ? undefined : parseFenceMarker(sourceLines[lastNonEmpty]!);
  if (
    wrapperOpening !== undefined
    && wrapperOpening.length >= 3
    && /^(?:markdown|md)?$/i.test(wrapperOpening.info)
    && wrapperClosing?.character === wrapperOpening.character
    && wrapperClosing.length >= wrapperOpening.length
    && wrapperClosing.info === ''
  ) {
    sourceLines = sourceLines.slice(firstNonEmpty + 1, lastNonEmpty);
  }

  let activeFence: FenceMarker | undefined;
  const lines: string[] = [];
  for (const line of sourceLines) {
    const fence = parseFenceMarker(line);
    if (activeFence === undefined) {
      if (fence !== undefined) {
        activeFence = fence;
        continue;
      }
      lines.push(line);
      continue;
    }

    if (
      fence !== undefined
      && fence.character === activeFence.character
      && fence.length >= activeFence.length
      && fence.info === ''
    ) {
      activeFence = undefined;
    }
  }
  return lines.join('\n');
}

function getHeading(line: string): string | undefined {
  return line.match(/^#{1,6}\s+(.+?)\s*#*\s*$/)?.[1];
}

function getHeadings(content: string): Set<string> {
  return new Set(
    outsideMarkdownFence(content)
      .split(/\r?\n/)
      .map(getHeading)
      .filter((heading): heading is string => heading !== undefined),
  );
}

function sectionContent(content: string, names: readonly string[]): string[] {
  const nameSet = new Set(names);
  let active = false;
  const result: string[] = [];

  for (const line of outsideMarkdownFence(content).split(/\r?\n/)) {
    const heading = getHeading(line);
    if (heading !== undefined) {
      active = nameSet.has(heading);
      continue;
    }
    if (active) {
      result.push(line);
    }
  }
  return result;
}

function parseTableRows(lines: readonly string[]): string[][] {
  return lines
    .map((line) => line.trim())
    .filter((line) => line.startsWith('|') && line.endsWith('|'))
    .map((line) => line.slice(1, -1).split('|').map((cell) => cell.trim()))
    .filter((cells) => !cells.every((cell) => /^:?-{2,}:?$/.test(cell)));
}

function findHeaderIndex(rows: readonly string[][], matcher: RegExp): number {
  return rows.findIndex((row) => row.some((cell) => matcher.test(cell)));
}

function findColumn(row: readonly string[], matcher: RegExp): number {
  return row.findIndex((cell) => matcher.test(cell));
}

function cleanCell(value: string | undefined): string {
  return value?.replace(/\s+/g, ' ').trim() ?? '';
}

function fulfilledRequirements(lines: readonly string[]): string[] {
  const rows = parseTableRows(lines);
  const headerIndex = findHeaderIndex(rows, /\u8981\u4ef6|requirement|subject|\u5bfe\u8c61/i);
  if (headerIndex >= 0) {
    const header = rows[headerIndex]!;
    const requirementColumn = findColumn(header, /\u8981\u4ef6|requirement|subject|\u5bfe\u8c61/i);
    const statusColumn = findColumn(header, /\u5145\u8db3|status|\u72b6\u614b/i);
    if (requirementColumn >= 0 && statusColumn >= 0) {
      return rows
        .slice(headerIndex + 1)
        .filter((row) => FULFILLED_STATUS.test(cleanCell(row[statusColumn])))
        .map((row) => cleanCell(row[requirementColumn]))
        .filter((value) => value.length > 0);
    }
  }

  return lines
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('|'))
    .filter((line) => /(?:^|[-:\uff1a])\s*(?:\u5145\u8db3|fulfilled|satisfied)(?:\s|$)/i.test(line))
    .map((line) => line.replace(/^[-*]\s*/, '').trim());
}

function unresolvedFindingCount(lines: readonly string[]): number {
  const rows = parseTableRows(lines);
  const headerIndex = findHeaderIndex(rows, /finding|\u89e3\u6d88\u72b6\u614b|resolution|status|\u72b6\u614b|disposition|\u88c1\u5b9a|\u4eca\u56de\u306e\u6271\u3044|treatment/i);
  if (headerIndex >= 0) {
    const statusColumn = findColumn(
      rows[headerIndex]!,
      /\u89e3\u6d88\u72b6\u614b|resolution|status|\u72b6\u614b|disposition|\u88c1\u5b9a|\u4eca\u56de\u306e\u6271\u3044|treatment/i,
    );
    if (statusColumn >= 0) {
      return rows
        .slice(headerIndex + 1)
        .filter((row) => UNRESOLVED_STATUS.test(cleanCell(row[statusColumn])))
        .length;
    }
  }

  return lines.filter((line) => UNRESOLVED_STATUS.test(line)).length;
}

function meaningfulLines(lines: readonly string[]): string[] {
  const tableSeparator = /^\|?\s*:?-{2,}(?:\s*\|\s*:?-{2,})+\s*\|?$/;
  return lines
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .filter((line, index, nonEmptyLines) => !tableSeparator.test(line)
      && !(line.startsWith('|') && tableSeparator.test(nonEmptyLines[index + 1] ?? '')));
}

function isNoItemsStatement(line: string): boolean {
  return /^[-*]?\s*(?:\u306a\u3057|\u8a72\u5f53\u306a\u3057|none)(?:\s*[\u3002.!]|\s*$)/i.test(line.trim());
}

function hasTableWithColumns(
  lines: readonly string[],
  firstColumnMatcher: RegExp,
  statusColumnMatcher: RegExp,
): boolean {
  return parseTableRows(lines).some((row) => (
    findColumn(row, firstColumnMatcher) >= 0
    && findColumn(row, statusColumnMatcher) >= 0
  ));
}

function isParseableReport(report: RunReportForSummary, contract: ReportContract): boolean {
  const sections = REPORT_SECTIONS[contract];
  const requirements = sectionContent(report.content, sections.requirements);
  const findings = sectionContent(report.content, sections.findings);
  const unverified = sectionContent(report.content, sections.unverified);

  if (contract === 'review-decision') {
    const inheritedProblems = sectionContent(report.content, REPORT_SECTION_NAMES.reviewDecisionInheritedProblems);
    if (
      hasTableWithColumns(inheritedProblems, /\u554f\u984cID|problem id/i, /\u73fe\u5728\u306e\u72b6\u614b|current status/i)
      || hasTableWithColumns(findings, /finding/i, /\u88c1\u5b9a|disposition|\u4eca\u56de\u306e\u6271\u3044|treatment/i)
    ) {
      return true;
    }
  }

  if (contract === 'review-decision' || contract === 'supervisor-validation') {
    return hasTableWithColumns(
      requirements,
      /\u8981\u4ef6|requirement|subject|\u5bfe\u8c61/i,
      /\u5145\u8db3|status|\u72b6\u614b/i,
    );
  }

  return [requirements, findings, unverified]
    .some((lines) => meaningfulLines(lines).length > 0);
}

function getOccurrence(filename: string): number {
  const occurrences = [...filename.matchAll(/(?:^|\/)iteration-(\d+)(?:--|\/)/g)]
    .map((match) => Number(match[1]));
  return occurrences.length > 0 ? Math.max(...occurrences) : -1;
}

function getContract(report: RunReportForSummary): ReportContract | undefined {
  const basename = report.filename.split('/').pop();
  if (basename === 'supervisor-validation.md') {
    const headings = getHeadings(report.content);
    return REPORT_SECTION_NAMES.supervisorValidationRequirements.some((name) => headings.has(name))
      || REPORT_SECTION_NAMES.supervisorValidationFindings.some((name) => headings.has(name))
      || REPORT_SECTION_NAMES.unverified.some((name) => headings.has(name))
      ? 'supervisor-validation'
      : undefined;
  }
  if (basename === 'summary.md') {
    const headings = getHeadings(report.content);
    return REPORT_SECTION_NAMES.supervisorSummaryRequirements.some((name) => headings.has(name))
      || REPORT_SECTION_NAMES.supervisorSummaryFindings.some((name) => headings.has(name))
      ? 'supervisor-summary'
      : undefined;
  }
  if (basename !== 'review-resolution.md') {
    return undefined;
  }

  const headings = getHeadings(report.content);
  if ([
    ...REPORT_SECTION_NAMES.reviewDecisionRequirements,
    ...REPORT_SECTION_NAMES.reviewDecisionInheritedProblems,
    ...REPORT_SECTION_NAMES.reviewDecisionFindings,
  ].some((name) => headings.has(name))) {
    return 'review-decision';
  }
  if (REPORT_SECTION_NAMES.supervisorValidationRequirements.some((name) => headings.has(name))) {
    return 'supervisor-validation';
  }
  return undefined;
}

function selectFinalReport(reports: readonly RunReportForSummary[]): {
  report: RunReportForSummary;
  contract: ReportContract;
} | undefined {
  const priority: readonly ReportContract[] = [
    'supervisor-validation',
    'review-decision',
    'supervisor-summary',
  ];
  const candidates = reports.flatMap((report) => {
    const contract = getContract(report);
    return contract === undefined
      ? []
      : [{ report, contract }];
  });

  candidates.sort((left, right) => {
    const occurrenceOrder = getOccurrence(right.report.filename) - getOccurrence(left.report.filename);
    if (occurrenceOrder !== 0) return occurrenceOrder;
    const depthOrder = left.report.filename.split('/').length - right.report.filename.split('/').length;
    if (depthOrder !== 0) return depthOrder;
    const leftScope = left.report.filename.split('/').slice(0, -1).join('/');
    const rightScope = right.report.filename.split('/').slice(0, -1).join('/');
    const scopeOrder = leftScope.localeCompare(rightScope);
    if (scopeOrder !== 0) return scopeOrder;
    const contractOrder = priority.indexOf(left.contract) - priority.indexOf(right.contract);
    if (contractOrder !== 0) return contractOrder;
    return left.report.filename.localeCompare(right.report.filename);
  });

  const primary = candidates[0];
  return primary !== undefined && isParseableReport(primary.report, primary.contract)
    ? primary
    : undefined;
}

export function summarizeRunReports(
  reports: readonly RunReportForSummary[],
): RunReportSummary | null {
  const selected = selectFinalReport(reports);
  if (selected === undefined) {
    return null;
  }

  const { report, contract } = selected;
  const sections = REPORT_SECTIONS[contract];
  const requirements = sectionContent(report.content, sections.requirements);
  const findingLines = sectionContent(report.content, sections.findings);
  const reviewHistory = sectionContent(report.content, sections.reviewHistory);
  const unverifiedGates = sectionContent(report.content, sections.unverified);
  const resultHeadings = [...getHeadings(report.content)]
    .filter((heading) => /^(?:\u7d50\u679c|Result):\s*\S/i.test(heading));

  return {
    fulfilledRequirements: fulfilledRequirements(requirements),
    unresolvedFindingCount: unresolvedFindingCount(findingLines),
    reviewHistory: [
      ...resultHeadings,
      ...meaningfulLines(reviewHistory),
    ],
    unverifiedGates: meaningfulLines(unverifiedGates)
      .filter((line) => !isNoItemsStatement(line)),
  };
}

export function formatRunReportSummary(summary: RunReportSummary): string {
  const sections = [
    '## \u6700\u7d42\u88c1\u5b9a\u30b5\u30de\u30ea\u30fc',
    '### \u5145\u8db3\u8981\u4ef6',
    ...(summary.fulfilledRequirements.length > 0 ? summary.fulfilledRequirements : ['\u8a18\u9332\u306a\u3057']),
    `### \u672a\u89e3\u6c7a finding: ${summary.unresolvedFindingCount}\u4ef6`,
    '### \u30ec\u30d3\u30e5\u30fc\u5c65\u6b74',
    ...(summary.reviewHistory.length > 0 ? summary.reviewHistory : ['\u8a18\u9332\u306a\u3057']),
  ];

  if (summary.unverifiedGates.length > 0) {
    sections.push('### \u672a\u5b9f\u8a3c\u30b2\u30fc\u30c8', ...summary.unverifiedGates);
  }

  return sections.join('\n');
}
