/**
 * Regression: `structured_output`  `output_contracts.report` with step So...
 * Report file is not a Markdown in Pasade 2.
 * (I'm sorry.)
 *
 * We're going to have to do this in a different way.
 * If you were to pass outputSchema to one of the most important documents in the history of the world, no.
 * So we're going to return the value of the file and return it as it is.
 * options  report phase Turn and follow the schema provider That’s what I’m talking about runAgent double
 * catching the exit.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OptionsBuilder } from '../core/workflow/engine/OptionsBuilder.js';
import { runReportPhase } from '../core/workflow/phase-runner.js';
import type { WorkflowState, WorkflowStep } from '../core/models/types.js';
import type { WorkflowEngineOptions } from '../core/workflow/types.js';

vi.mock('../agents/runner.js', () => ({
  runAgent: vi.fn(),
}));

import { runAgent } from '../agents/runner.js';

const REPORT_DIR_REL = join('.takt', 'runs', 'sample-run', 'reports');
const PHASE1_STRUCTURED_JSON = '{"status":"COMPLETE"}';
const PHASE2_MARKDOWN = '# Research Result (v2)\n\n## Summary\n\nStructured output plus Markdown report.';

function createStep(): WorkflowStep {
  return {
    name: 'researcher',
    persona: 'researcher',
    personaDisplayName: 'Researcher',
    instruction: 'Run the reproduction test',
    passPreviousResponse: false,
    outputContracts: [{ name: 'repro.md', format: 'markdown' }],
    structuredOutput: {
      schemaRef: 'researcher-status',
      schema: {
        type: 'object',
        properties: { status: { type: 'string' } },
        required: ['status'],
        additionalProperties: false,
      },
    },
  };
}

function createState(): WorkflowState {
  return {
    workflowName: 'structured-report-repro',
    currentStep: 'researcher',
    iteration: 1,
    stepOutputs: new Map(),
    structuredOutputs: new Map(),
    systemContexts: new Map(),
    effectResults: new Map(),
    userInputs: [],
    personaSessions: new Map([['["researcher","claude-sdk"]', 'phase1-session']]),
    stepIterations: new Map(),
    restoredStepIterationNames: new Set(),
    dynamicParallelSelections: new Map(),
    dynamicFacetSelections: new Map(),
    status: 'running',
  };
}

function createBuilder(cwd: string, step: WorkflowStep): OptionsBuilder {
  const engineOptions: WorkflowEngineOptions = {
    projectCwd: cwd,
    provider: 'claude',
    structuredCaller: {
      evaluateCondition: vi.fn(),
      judgeStatus: vi.fn(),
      decomposeTask: vi.fn(),
      requestMoreParts: vi.fn(),
    },
  } as unknown as WorkflowEngineOptions;

  return new OptionsBuilder(
    engineOptions,
    () => cwd,
    () => cwd,
    () => undefined,
    () => REPORT_DIR_REL,
    () => 'en',
    () => 'structured-report-repro',
    () => undefined,
    () => 'task',
    () => ({ kind: 'not_a_git_repository' as const }),
  );
}

/** If the schema is requested, the schema is JSON is the actual word provider Comment */
function stubSchemaHonoringProvider(): void {
  vi.mocked(runAgent).mockImplementation(async (persona, instruction, options) => {
    options?.onPromptResolved?.({
      systemPrompt: typeof persona === 'string' ? persona : '',
      userInstruction: instruction,
    });
    const requestedSchema = options?.outputSchema !== undefined;
    return {
      persona: 'researcher',
      status: 'done',
      content: requestedSchema ? PHASE1_STRUCTURED_JSON : PHASE2_MARKDOWN,
      timestamp: new Date('2026-08-08T00:00:00Z'),
      sessionId: 'phase1-session',
      ...(requestedSchema ? { structuredOutput: { status: 'COMPLETE' } } : {}),
    };
  });
}

describe('report phase with structured_output', () => {
  let cwd: string;

  beforeEach(() => {
    vi.clearAllMocks();
    cwd = mkdtempSync(join(tmpdir(), 'takt-structured-report-'));
  });

  afterEach(() => {
    rmSync(cwd, { recursive: true, force: true });
  });

  it('writes the Phase 2 Markdown report instead of the Phase 1 structured output', async () => {
    // Given: step with serv_output and report
    const step = createStep();
    const builder = createBuilder(cwd, step);
    stubSchemaHonoringProvider();
    const ctx = builder.buildPhaseRunnerContext(
      step,
      createState(),
      PHASE1_STRUCTURED_JSON,
      () => {},
    );

    // When
    const writtenReports: string[] = [];
    await runReportPhase(step, 1, ctx, (reportName) => writtenReports.push(reportName));

    // Then
    const reportContent = readFileSync(join(cwd, REPORT_DIR_REL, 'repro.md'), 'utf-8');
    expect(reportContent).toBe(PHASE2_MARKDOWN);
    expect(writtenReports).toEqual(['repro.md']);
    expect(vi.mocked(runAgent)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(runAgent).mock.calls[0]?.[2]?.outputSchema).toBeUndefined();
    expect(vi.mocked(runAgent).mock.calls[0]?.[2]?.sessionId).toBe('phase1-session');
  });
});
