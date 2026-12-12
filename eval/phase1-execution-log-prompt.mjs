import { expandLargeRecord } from './phase1-execution-log-fixtures.mjs';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Phase1ExecutionLog } from '../dist/core/workflow/phase1-execution-log.js';
import { ReportInstructionBuilder } from '../dist/core/workflow/instruction/ReportInstructionBuilder.js';
import { mergeCliReviewConfig, resolveSourceDirectory } from './providers/cli-review.mjs';

const format = [
  '# Coding Review',
  '## Result',
  'Determine and describe the basis.',
  '## The scope of the actual confirmation',
  'Include confirmed files, commands and results.',
  '## Findings',
  'Only the problem that you have confirmed.',
  '## Unconfirmed',
  'Specify the scope that cannot be confirmed from the execution record.',
].join('\n');

export default function buildPhase1ExecutionLogPrompt({ vars, config }) {
  const cwd = resolveSourceDirectory(mergeCliReviewConfig(config));
  const log = JSON.parse(vars.phase1_log);
  if (!Array.isArray(log)) throw new Error('phase1_log must be a JSON array');
  if (vars.large_record) expandLargeRecord(log);
  const step = {
    name: 'review',
    persona: 'coding-reviewer',
    personaDisplayName: 'Coding Reviewer',
    instruction: vars.task,
    outputContracts: [{ name: 'coding-review.md', format }],
  };
  const directory = mkdtempSync(join(tmpdir(), 'takt-phase1-log-eval-'));
  process.on('exit', () => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, 'phase1-execution.jsonl');
  const executionLog = new Phase1ExecutionLog();
  for (const entry of log) {
    if (entry.kind === 'instruction') {
      executionLog.recordInstruction(entry.reason, entry.prompt, entry.source);
      if (entry.dispatched) executionLog.markDispatched(entry.source);
    } else if (entry.kind === 'provider_event') executionLog.recordEvent(entry.event, entry.source);
    else if (entry.kind === 'attempt_result') executionLog.recordResult(entry, entry.source);
    else throw new Error(`Unknown execution entry: ${entry.kind}`);
  }
  const content = executionLog.toReportInput();
  writeFileSync(path, content);
  return new ReportInstructionBuilder(step, {
    cwd,
    task: vars.task,
    reportDir: join(cwd, '.takt/reports'),
    stepIteration: 1,
    language: vars.language ?? 'en',
    targetFile: 'coding-review.md',
    lastResponse: vars.last_response,
    phase1ExecutionLog: { path, byteSize: Buffer.byteLength(content), stepName: step.name, stepIteration: 1 },
  }).build();
}
