import { createLogger } from '../../../shared/utils/index.js';
import type {
  AgentResponse,
  LoopMonitorConfig,
  WorkflowMaxSteps,
  WorkflowResumePointEntry,
  WorkflowState,
  WorkflowStep,
} from '../../models/types.js';
import { resolveLoopMonitorJudgeProviderModel } from '../provider-resolution.js';
import type { InternalAgentSeats } from '../../models/config-types.js';
import {
  LOOP_JUDGE_ROUTING_KEY,
  loopJudgeProviderFields,
  loopJudgeStepName,
} from '../loop-judge-step.js';
import type { RuntimeStepResolution, StepProviderInfo } from '../types.js';
import { incrementStepIteration } from './state-manager.js';
import type { OptionsBuilder } from './OptionsBuilder.js';
import type { StepExecutor } from './StepExecutor.js';
import { formatWorkflowRuleCondition } from '../../models/workflow-rule-condition.js';
import {
  createWorkflowStepDeadline,
  type WorkflowStepAbortSignalContext,
} from './step-deadline.js';

const log = createLogger('loop-monitor-judge-runner');

interface LoopMonitorJudgeRunnerDeps {
  optionsBuilder: OptionsBuilder;
  stepExecutor: StepExecutor;
  stepAbortSignalContext: WorkflowStepAbortSignalContext;
  state: WorkflowState;
  task: string;
  getMaxSteps: () => WorkflowMaxSteps;
  language?: string;
  updatePersonaSession: (persona: string, sessionId: string | undefined) => void;
  resolveNextStepFromDone: (step: WorkflowStep, response: AgentResponse) => string;
  onStepStart: (
    step: WorkflowStep,
    iteration: number,
    instruction: string,
    providerInfo: StepProviderInfo | undefined,
    resumeStepName: string,
    stepIteration: number,
  ) => WorkflowResumePointEntry[];
  onStepComplete: (
    step: WorkflowStep,
    response: AgentResponse,
    instruction: string,
    resumeStepName: string,
    workflowStack: WorkflowResumePointEntry[],
  ) => void;
  emitCollectedReports: () => void;
  resetCycleDetector: () => void;
  /** Use the resolved loop-judge seat from runtime.yaml internal_agents. */
  internalAgentSeats?: InternalAgentSeats;
}

export class LoopMonitorJudgeRunner {
  constructor(private readonly deps: LoopMonitorJudgeRunnerDeps) {}

  async run(
    monitor: LoopMonitorConfig,
    cycleCount: number,
    triggeringStep: WorkflowStep,
    triggeringRuntime: RuntimeStepResolution | undefined,
    fallbackNextStep: string,
  ): Promise<string> {
    const resolvedRuntime = this.resolveJudgeRuntime(monitor, cycleCount, triggeringStep, triggeringRuntime);
    const judgeStep = this.createJudgeStep(monitor, cycleCount, triggeringStep);
    log.info('Running loop monitor judge', {
      cycle: monitor.cycle,
      cycleCount,
      threshold: monitor.threshold,
    });

    const maxSteps = this.deps.getMaxSteps();
    this.deps.state.iteration++;
    const stepIteration = incrementStepIteration(this.deps.state, judgeStep.name);
    const baseInstruction = this.deps.stepExecutor.prepareInstruction(
      judgeStep,
      stepIteration,
      this.deps.state,
      this.deps.task,
      maxSteps,
    );
    const prebuiltInstruction = baseInstruction;

    const providerInfo = this.deps.optionsBuilder.resolveStepProviderModel(judgeStep, resolvedRuntime);
    const deadline = createWorkflowStepDeadline(
      providerInfo.provider,
      providerInfo.providerOptions,
      this.deps.stepAbortSignalContext.getAbortSignal(),
    );
    try {
      return await this.deps.stepAbortSignalContext.runWith(deadline, async () => {
        const stepEventWorkflowStack = this.deps.onStepStart(
          judgeStep,
          this.deps.state.iteration,
          prebuiltInstruction.text,
          providerInfo,
          triggeringStep.name,
          stepIteration,
        );

        const { response, instruction } = await this.deps.stepExecutor.runNormalStep(
          judgeStep,
          this.deps.state,
          this.deps.task,
          maxSteps,
          this.deps.updatePersonaSession,
          prebuiltInstruction,
          resolvedRuntime,
        );

        this.deps.emitCollectedReports();
        this.deps.onStepComplete(
          judgeStep,
          response,
          instruction,
          triggeringStep.name,
          stepEventWorkflowStack,
        );

        if (response.status !== 'done') {
          // A judge failure should leave the workflow on its normal transition.
          // Reset detection as on success so the failing judge is not called again
          // at the end of each subsequent cycle.
          log.warn('Loop monitor judge did not produce a decision; continuing with the natural transition', {
            cycle: monitor.cycle,
            status: response.status,
            error: response.error,
            fallbackNextStep,
          });
          this.deps.resetCycleDetector();
          return fallbackNextStep;
        }
        const nextStep = this.deps.resolveNextStepFromDone(judgeStep, response);
        log.info('Loop monitor judge decision', {
          cycle: monitor.cycle,
          nextStep,
          matchedRuleIndex: response.matchedRuleIndex,
        });
        this.deps.resetCycleDetector();
        return nextStep;
      });
    } finally {
      deadline.dispose();
    }
  }

  private createJudgeStep(
    monitor: LoopMonitorConfig,
    cycleCount: number,
    triggeringStep: WorkflowStep,
  ): WorkflowStep {
    const instruction = (monitor.judge.instruction ?? this.buildDefaultInstruction(monitor, cycleCount))
      .replace(/\{cycle_count\}/g, String(cycleCount));
    return {
      name: loopJudgeStepName(monitor.cycle),
      inputReports: monitor.judge.inputReports,
      engineSynthesized: true,
      internalPromptContext: { kind: 'loop_monitor', ownerStepName: triggeringStep.name },
      internalFreshSession: true,
      persona: monitor.judge.persona,
      personaPath: monitor.judge.personaPath,
      personaDisplayName: LOOP_JUDGE_ROUTING_KEY,
      providerRoutingPersonaKey: LOOP_JUDGE_ROUTING_KEY,
      ...loopJudgeProviderFields(this.deps.internalAgentSeats),
      edit: false,
      instruction,
      rules: monitor.judge.rules,
      passPreviousResponse: true,
    };
  }

  /**
   * Resolve the judge's provider and model independently of the triggering step.
   * Prefer explicit routing or persona configuration for the judge. Fall back to
   * the triggering step's resolved provider and model, including any rate-limit
   * fallback, only when the judge has no explicit assignment. This lets operators
   * choose an independent judge to avoid having the same model assess its own loop.
   */
  private resolveJudgeRuntime(
    monitor: LoopMonitorConfig,
    cycleCount: number,
    triggeringStep: WorkflowStep,
    triggeringRuntime?: RuntimeStepResolution,
  ): RuntimeStepResolution {
    const draftJudgeStep = this.createJudgeStep(monitor, cycleCount, triggeringStep);
    const judgeProviderInfo = this.deps.optionsBuilder.resolveStepProviderModelBeforeAutoRouting(draftJudgeStep);
    const triggeringProviderInfo = this.deps.optionsBuilder.resolveStepProviderModel(
      triggeringStep,
      triggeringRuntime,
    );
    const providerInfo = resolveLoopMonitorJudgeProviderModel({
      judgeProviderInfo,
      triggeringProviderInfo,
    });
    return { providerInfo };
  }

  private buildDefaultInstruction(monitor: LoopMonitorConfig, cycleCount: number): string {
    const cycleNames = monitor.cycle.join(' → ');
    const rulesDesc = monitor.judge.rules
      .map((rule) => `- ${formatWorkflowRuleCondition(rule.condition)} → ${rule.next}`)
      .join('\n');

    return [
      `The step cycle [${cycleNames}] has repeated ${cycleCount} times.`,
      '',
      'Determine whether this loop is healthy (making progress) or unproductive (repeating the same issues).',
      '',
      '**Decision options:**',
      rulesDesc,
      '',
      '**Judgment criteria:**',
      '- Are new issues being found/fixed in each cycle?',
      '- Are the same findings being repeated?',
      '- Is there overall progress?',
    ].join('\n');
  }
}
