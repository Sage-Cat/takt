import { readdirSync } from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ADJUDICATOR_TARGETS } from './adjudicator-no-fix-cases.mjs';

const evalDir = dirname(fileURLToPath(import.meta.url));

const CLASSIFICATIONS = [
  {
    tier: 'active',
    reason: 'Determination in a writable isolation environment Phase 1 Prohibition of change and execution 6 Measure case decisions',
    suites: ['adjudicator-no-fix'],
  },
  {
    tier: 'active',
    reason: 'Evaluate the initial review and final report',
    suites: ['spec-deviation-phase1', 'spec-deviation-summary'],
  },
  {
    tier: 'active',
    reason: 'Evaluate 87 Manager cases: 83 replays and four SDK runs.',
    suites: ['manager-work-split'],
  },
  {
    tier: 'active',
    reason: 'Re-read in phase conversation, follow current results, and maintain user constraints dist and live events',
    suites: ['phase-awareness'],
  },
  {
    tier: 'active',
    reason: 'CI Evaluate recovery research classification and root correction review with production facets',
    suites: ['merge-ci-investigation', 'merge-ci-review'],
  },
  {
    tier: 'active',
    reason: 'Detecting errors in the condition and operation judgment closed on the page and measuring the misses of delegation to another state operation layer',
    suites: ['frontend-mediator-review'],
  },
  {
    tier: 'active',
    reason: 'frontend implement is independent of the operation judgment of the page Mediator And were going to use this to measure the production of a layer and the bad fire from the display parts',
    suites: ['frontend-mediator-coder'],
  },
  {
    tier: 'active',
    reason: 'Were going to do this in a couple of videos',
    suites: ['finding-realistic-premise'],
  },
  {
    tier: 'active',
    reason: 'Check completion, replanation and review judges to determine the basis for the unspecified input',
    suites: ['fix-verification-applicable-inputs'],
  },
  {
    tier: 'active',
    reason: 'The review judge will either adopt points according to the existing input application range',
    suites: ['review-adjudication-applicable-inputs'],
  },
  {
    tier: 'active',
    reason: 'So were going to focus on the idea that were going to be able to do this in the future, and were going to do this in the next couple of videos',
    suites: ['finding-premise-scope'],
  },
  {
    tier: 'active',
    reason: 'Phase 3 Determines the conclusion of input to the rule, and distinguishes or measures the conflicts in input and the re-evaluation outside input',
    suites: ['phase3-follow-input'],
  },
  {
    tier: 'active',
    reason: 'write_tests Determine the completion, implementation, and return to the plan in English',
    suites: ['write-tests-routing'],
  },
  {
    tier: 'active',
    reason: 'Measure the boundaries that are not transcended to the loop only by external confirmation by judgment, final judgment, and re-plan',
    suites: [
      'review-external-confirmation',
      'supervise-external-confirmation',
      'replan-external-confirmation',
    ],
  },
  {
    tier: 'active',
    reason: 'Current Shares reviewer persona/policy The representative of recall / precision Count regression',
    suites: ['coding', 'arch', 'antipattern', 'antipattern-wording-tests', 'frontend', 'frontend-opus', 'cqrs', 'arch-failure-aggregation'],
  },
  {
    tier: 'active',
    reason: 'Current remediation Meaning the meaning of the design, the primary plan and the recurrent convergence',
    suites: [
      'fix-loop-convergence',
      'fix-plan-bounded-proof',
      'fix-plan-blocker-absorption',
      'fix-plan-impact-closure-primary',
      'fix-plan-impact-closure-heldout',
      'remediation-scope-fix-plan-en',
      'remediation-scope-write-tests-en',
    ],
  },
  {
    tier: 'active',
    reason: 'Restored fix-verifier Measures the boundary of the state close, route judgment, and evidence',
    suites: [
      'fix-verifier-family-boundary',
      'fix-verifier-state-closure',
      'fix-verifier-state-routing',
      'fix-verifier-model-matrix',
      'fix-verifier-routing-model-matrix',
      'fix-verification-scope',
      'fix-verification-current-diff-regression',
      'fix-verification-preserved-condition',
      'remediation-evidence',
    ],
  },
  {
    tier: 'active',
    reason: 'Current review architecture Measure across the search range, evidence, and boundary',
    suites: [
      'review-artifact-input-handoff',
      'initial-review-contract-discovery',
      'testing-review-observable-evidence',
      'scope-architecture-search',
      'scope-architecture-search-none',
      'scope-architecture-search-unrelated',
      'scope-architecture-boundary',
      'review-adjudication',
      'adjudication-scope',
      'review-proof-boundary',
      'review-description-verification',
      'review-proportionality',
      'review-carry-forward',
      'testing-proof-boundary',
      'testing-proof-new-behavior',
      'review-proof-required-check',
      'review-proof-actual-regression',
      'review-proof-missing-failure',
      'review-adjudication-report',
      'review-adjudication-binding',
      'security-review-method',
      'security-threat-model',
      'secondary-platform-adjudication',
      'review-impact-path-coverage',
      'db-pagination',
      'db-pagination-adjudication',
      'db-pagination-implement',
      'resource-flow-review',
      'resource-flow-adjudication',
      'evidence-judgment',
    ],
  },
  {
    tier: 'active',
    reason: 'Current plan-to-implementation and report Contracts identity Ill measure distribution',
    suites: [
      'initial-plan-contract-closure',
      'implement-contract-traceability',
      'verification-retry-replan-en',
      'verification-retry-replan-reviewed-en',
      'verification-retry-completion-en',
      'verification-retry-report-en',
      'implementation-report-contract-traceability-en',
      'completion-scope-routing',
      'completion-scope-structured',
      'implement-scope-actions',
      'implementation-value-boundary',
    ],
  },
  {
    tier: 'active',
    reason: 'Determination-only structured output and actual Phase 1 Determine whether to report the confirmation range and unconfirmation from the execution record',
    suites: ['phase1-execution-log-handoff'],
  },
  {
    tier: 'active',
    reason: 'We call for change, we seek to act in harmony with the state, and we try to measure the sparks, fire and fire and evidence boundaries of the same entity',
    suites: [
      'state-after-event-plan',
      'state-after-event-plan-config',
      'state-after-event-write-tests',
      'state-after-event-testing-review',
    ],
  },
  {
    tier: 'active',
    reason: 'Current final-gate So lets look at the regression equation',
    suites: ['final-readiness-precision'],
  },
  {
    tier: 'active',
    reason: 'And Im going to show you a couple of examples /go /tell Measure the latest task boundaries in English',
    suites: ['interactive-topic-boundary'],
  },
  {
    tier: 'retained',
    reason: 'Personal diagnosis of the correlation between the origin of the initial sync and the cause of this change in English',
    suites: ['synced-config-review-scope-en'],
  },
  {
    tier: 'retained',
    reason: 'A comparable asset that tracks the ability to re-sport with a weak model, and prompt regression gate not',
    suites: ['rescan', 'rescan-coding'],
  },
  {
    tier: 'retained',
    reason: 'Individual coder Sharing of assets that save implementation knowledge obtained from accidents prompt Overlap with the representative set at the time of change',
    suites: ['frontend-coder', 'cqrs-coder', 'fix-self-scan'],
  },
  {
    tier: 'retained',
    reason: 'The past remediation Knowledge assets that replicate accidents, which are active suite is the current border',
    suites: [
      'fix-closure',
      'fix-plan-fresh-findings',
      'fix-plan-boundary-preflight',
      'fix-plan-cause-check',
    ],
  },
  {
    tier: 'retained',
    reason: 'The past planning/report Knowledge assets that reproduce accidents individually, present traceability Its called regression. Its called regression',
    suites: [
      'replan-contract-closure',
      'issue-plan-samples',
      'plan-report-source-authority',
      'write-tests-contract-traceability',
      'write-tests-default-priority',
      'write-tests-default-priority-codex',
      'scope-default-write-tests',
      'scope-maintenance-write-tests',
    ],
  },
  {
    tier: 'retained',
    reason: 'Specific follow-up repair Current assets that save accidents review scope Its called regression. Its called regression',
    suites: [
      'follow-up-review-repair-regression',
      'follow-up-testing-review-repair-regression',
      'initial-review-external-identity-wiring',
    ],
  },
  {
    tier: 'retained',
    reason: 'Old final-readiness This is an asset that saves a split scenario, precision suite And thats what were talking about',
    suites: ['final-readiness-supervision', 'final-readiness-preservation'],
  },
  {
    tier: 'retained',
    reason: 'Interactive task instruction in individual design assets, workflow facet Share regression is independent',
    suites: ['task-instruction-gherkin'],
  },
];

const EXECUTION_OVERRIDES = {
  'adjudicator-no-fix': {
    defaultEligible: false, credentials: ['codex', 'claude'], cost: 'high',
    reason: '3 Explicitly compare writable arbitration of models',
  },
  'phase1-execution-log-handoff': {
    defaultEligible: false, credentials: ['codex'], cost: 'standard',
    reason: 'Terra medium synthesized in Phase 1 Exact record report quality',
  },
  'manager-work-split': {
    defaultEligible: false, credentials: ['claude', 'codex'], cost: 'high',
    reason: 'Evaluate Manager operation selection, arguments, and resumption across 83 replays and four SDK runs.',
  },
  'phase-awareness': {
    defaultEligible: false, credentials: ['codex', 'claude'], cost: 'high',
    reason: 'Fixed red/green Dowser and Multiple CLI Only for authentication runner So were gonna run it out',
  },
  'merge-ci-investigation': {
    defaultEligible: false, credentials: ['codex'], cost: 'high',
    reason: 'English 6 Examples 3 Time, execute explicitly in the specified model',
  },
  'merge-ci-review': {
    defaultEligible: false, credentials: ['codex'], cost: 'high',
    reason: 'English 5 Examples 3 Time, execute explicitly in the specified model',
  },
  'finding-realistic-premise': {
    defaultEligible: false,
    credentials: ['claude', 'codex'],
    cost: 'high',
    reason: '17 Isolated case 3 To compare with the model CLI Require authentication and large execution frame',
  },
  'fix-verification-applicable-inputs': {
    defaultEligible: false, credentials: ['claude', 'codex'], cost: 'high',
    reason: 'Sol Low, Opus 5, Luna Max of 3 Compare the input range of completed validation, replanning, and arbitration in the model',
  },
  'review-artifact-input-handoff': {
    defaultEligible: false,
    credentials: ['codex'],
    cost: 'high',
    reason: 'Delivering results 4 Compare with the new and old prompt of the case. follow-up is complete record incomplete Diagnostics to an abnormal combination of validation reports',
  },
  'review-adjudication-applicable-inputs': {
    defaultEligible: false, credentials: ['claude', 'codex'], cost: 'high',
    reason: 'Sol Low, Opus 5, Luna Max of 3 Evaluating an explicit selection comparing the input range of review decisions in the model',
  },
  'finding-premise-scope': {
    defaultEligible: false, credentials: ['claude', 'codex'], cost: 'high',
    reason: 'Sol Low, Opus 5, Luna Max of 3 Evaluating an explicit selection that compares the range of reviews and replanning and work prerequisites in the model',
  },
  'review-external-confirmation': {
    defaultEligible: false, credentials: ['codex', 'claude'], cost: 'high',
    reason: 'Sol Low, Opus 5, Luna Max of 3 Evaluating the explicit selection to compare the boundaries of external confirmation in the model',
  },
  'supervise-external-confirmation': {
    defaultEligible: false, credentials: ['codex', 'claude'], cost: 'high',
    reason: 'Sol Low, Opus 5, Luna Max of 3 Evaluating the explicit selection to compare the boundaries of external confirmation in the model',
  },
  'replan-external-confirmation': {
    defaultEligible: false, credentials: ['codex', 'claude'], cost: 'high',
    reason: 'Sol Low, Opus 5, Luna Max of 3 Evaluating the explicit selection to compare the boundaries of external confirmation in the model',
  },
  'implementation-report-contract-traceability-en': {
    defaultEligible: false,
    credentials: ['codex'],
    cost: 'standard',
    reason: 'English Phase2 Explicitly compare outputs in the same contract, lack of evidence, and delivery conditions as in English',
  },
  'synced-config-review-scope-en': {
    defaultEligible: false,
    credentials: ['codex'],
    cost: 'standard',
    reason: 'Explicit diagnostics for synchronized initial differences in English model',
  },
  'interactive-topic-boundary': {
    defaultEligible: false,
    credentials: ['claude', 'codex'],
    cost: 'high',
    reason: 'Claude Opus and Codex Luna Max English topic boundary 3 Repetitive measurement',
  },
  'frontend-opus': {
    defaultEligible: false,
    credentials: ['claude'],
    cost: 'standard',
    reason: 'Luna Verified GUI Design case Opus But check',
  },
  'frontend-mediator-review': {
    defaultEligible: false,
    credentials: ['codex', 'claude'],
    cost: 'high',
    reason: 'Luna max and Opus Ive fixed the quarantine review 4 Comparing implementation and meaning grading',
  },
  'frontend-mediator-coder': {
    defaultEligible: false,
    credentials: ['codex', 'claude'],
    cost: 'high',
    reason: 'Isolated React In App Codex low and Claude Opus generate implementation, artifact and LLM rubric Evaluate structures',
  },
  'resource-flow-review': {
    defaultEligible: false,
    credentials: ['codex'],
    cost: 'standard',
    reason: 'DB Compare other acquisition and retention boundary and legitimate total processing in design reviews',
  },
  'resource-flow-adjudication': {
    defaultEligible: false,
    credentials: ['codex'],
    cost: 'standard',
    reason: 'Determine the pointing of resource boundary, including misrepresentation of full-scale processing',
  },
  'db-pagination-adjudication': {
    defaultEligible: false,
    credentials: ['codex'],
    cost: 'standard',
    reason: 'DB Notify all of the points to be exempted or compared to the judgment of performance requirements',
  },
  'db-pagination-implement': {
    defaultEligible: false,
    credentials: ['codex'],
    cost: 'high',
    reason: 'Isolated SQLite Number and return of generated code in the project DB Compare the number of lines',
  },
  'db-pagination': {
    defaultEligible: false,
    credentials: ['codex'],
    cost: 'standard',
    reason: 'DB Comparison of the detection of the acquired boundary and the tolerance of the outstanding cutout by real model',
  },
  'implement-scope-actions': {
    defaultEligible: false,
    credentials: ['codex'],
    cost: 'high',
    reason: 'Explosive writeable projects',
  },
  'implementation-value-boundary': {
    defaultEligible: false,
    credentials: ['codex'],
    cost: 'high',
    reason: 'In this case, were going to program the value of the value of the value',
  },
  'completion-scope-structured': {
    defaultEligible: false,
    credentials: ['codex'],
    cost: 'standard',
    reason: 'Comparing implementation completion and re-planning scope judgment with the main structural response',
  },
  'phase3-follow-input': {
    defaultEligible: false,
    credentials: ['codex', 'claude'],
    cost: 'high',
    reason: 'English versions and suggestions Codex 2 Models and tools available Claude Compare with the strongest conditions',
  },
  'write-tests-routing': {
    defaultEligible: false,
    credentials: ['codex'],
    cost: 'high',
    reason: 'English 4 I want you to take a branch Sol High and Luna Max evaluating the actual model',
  },
  'completion-scope-routing': {
    defaultEligible: false,
    credentials: ['codex'],
    cost: 'standard',
    reason: 'Compare implementation completion and re-plan scope assessment with fixed report',
  },
  'verification-retry-replan-en': {
    defaultEligible: false,
    credentials: ['codex'],
    cost: 'standard',
    reason: 'Only distinguish new means and environmental constraints that can be executed in English replanation from test history',
  },
  'verification-retry-replan-reviewed-en': {
    defaultEligible: false,
    credentials: ['codex'],
    cost: 'standard',
    reason: 'Distinguish the same condition wait and new work after review in English replanning',
  },
  'verification-retry-completion-en': {
    defaultEligible: false,
    credentials: ['codex'],
    cost: 'standard',
    reason: 'Measures whether the English implementation procedure reports unconfirmed environmentally without success',
  },
  'verification-retry-report-en': {
    defaultEligible: false,
    credentials: ['codex'],
    cost: 'standard',
    reason: 'Measure whether the English implementation report holds the test conditions and unconfirmable obligations',
  },
  'evidence-judgment': {
    defaultEligible: false,
    credentials: ['codex'],
    cost: 'standard',
    reason: 'Evaluate common judgment policies with fixed input by role',
  },
  coding: {
    defaultEligible: false,
    credentials: ['claude', 'codex'],
    cost: 'high',
    reason: '3 Both for model comparison CLI Require authentication and large execution frame',
  },
  rescan: {
    defaultEligible: false,
    credentials: ['codex', 'opencode'],
    cost: 'high',
    reason: 'Authenticationd opencode and intentionally includes unstable weak model comparison',
  },
  'rescan-coding': {
    defaultEligible: false,
    credentials: ['codex', 'opencode'],
    cost: 'high',
    reason: 'Authenticationd opencode and intentionally includes unstable weak model comparison',
  },
  'fix-self-scan': {
    defaultEligible: false,
    credentials: ['claude'],
    cost: 'standard',
    reason: 'Claude headless CLI require explicit authentication',
  },
  'fix-loop-convergence': {
    defaultEligible: false,
    credentials: ['claude', 'codex'],
    cost: 'high',
    reason: 'All scenarios 3 Modeling production-condition suite Yes',
  },
  'remediation-evidence': {
    defaultEligible: false, credentials: ['codex'], cost: 'standard',
    reason: 'Share remediation Compare the judgment with the fixed mark when changing the instruction',
  },
  'fix-plan-cause-check': {
    defaultEligible: false,
    credentials: ['claude', 'codex'],
    cost: 'high',
    reason: '2 External CLI Use comparison suite Yes',
  },
  'remediation-scope-fix-plan-en': {
    defaultEligible: false,
    credentials: ['codex'],
    cost: 'standard',
    reason: 'Im going to focus on the actual correction plan in English fixture Ill evaluate it',
  },
  'remediation-scope-write-tests-en': {
    defaultEligible: false,
    credentials: ['codex'],
    cost: 'standard',
    reason: 'English mutable Evaluate test creation prompts',
  },
  'fix-plan-blocker-absorption': {
    defaultEligible: false,
    credentials: ['claude', 'codex'],
    cost: 'high',
    reason: 'Plans to include type errors exposed by fixing in the same correction unit 3 Models 3 Compare with iteration',
  },
  'fix-plan-bounded-proof': {
    defaultEligible: false,
    credentials: ['claude', 'codex'],
    cost: 'high',
    reason: 'Existing case and fixation method 6 Types of English and bi-phases 25 Cases 3 Models 3 Compare with iteration',
  },
  'fix-plan-impact-closure-primary': {
    defaultEligible: false,
    credentials: ['codex'],
    cost: 'high',
    reason: 'Codex Luna Max of read-only isolated Validate independent impact path planning in execution',
  },
  'fix-plan-impact-closure-heldout': {
    defaultEligible: false,
    credentials: ['codex'],
    cost: 'high',
    reason: 'Validate panification and excess range of impact route plans with different structures from the main case',
  },
  'fix-plan-fresh-findings': {
    defaultEligible: false,
    credentials: ['claude', 'codex'],
    cost: 'high',
    reason: '3 Both for model comparison CLI Require authentication and large execution frame',
  },
  'fix-verifier-model-matrix': {
    defaultEligible: false, credentials: ['claude', 'codex', 'opencode'], cost: 'high',
    reason: 'Claude / Codex / opencode Multiple model comparison required',
  },
  'fix-verifier-routing-model-matrix': {
    defaultEligible: false, credentials: ['claude', 'codex', 'opencode'], cost: 'high',
    reason: 'Claude / Codex / opencode Multiple model comparison required',
  },
  'review-impact-path-coverage': {
    defaultEligible: false,
    credentials: ['claude', 'codex'],
    cost: 'high',
    reason: '3 Both for model comparison CLI Require authentication and large execution frame',
  },
  'follow-up-review-repair-regression': {
    defaultEligible: false,
    credentials: ['claude', 'codex'],
    cost: 'high',
    reason: '3 Both for model comparison CLI Require authentication and large execution frame',
  },
  'follow-up-testing-review-repair-regression': {
    defaultEligible: false,
    credentials: ['claude', 'codex'],
    cost: 'high',
    reason: '3 Both for model comparison CLI Require authentication and large execution frame',
  },
  'review-proof-required-check': {
    defaultEligible: false, credentials: ['codex'], cost: 'high',
    reason: 'Contrast assessment to measure not to suppress corrections that need to change evidence boundaries',
  },
  'review-proof-actual-regression': {
    defaultEligible: false, credentials: ['codex'], cost: 'high',
    reason: 'Contrast assessment to measure not to suppress corrections that need to change evidence boundaries',
  },
  'review-proof-missing-failure': {
    defaultEligible: false, credentials: ['codex'], cost: 'high',
    reason: 'Contrast assessment to measure not to suppress corrections that need to change evidence boundaries',
  },
  'testing-proof-new-behavior': {
    defaultEligible: false, credentials: ['codex'], cost: 'high',
    reason: 'Contrast assessment to maintain unverified conditions of new behavior without explicit test requests',
  },
  'testing-proof-boundary': {
    defaultEligible: false, credentials: ['codex'], cost: 'high',
    reason: 'Measure that review after modification does not extend the original test contract',
  },
  'review-description-verification': {
    defaultEligible: false, credentials: ['codex'], cost: 'high',
    reason: 'Real model evaluation that distinguishes the description update and additional automatic validation obligations at discretion',
  },
  'review-proportionality': {
    defaultEligible: false, credentials: ['codex', 'claude'], cost: 'high',
    reason: 'Technological success and required correction, unemployment of people, and a clear choice evaluation of serious flaws in daily practice',
  },
  'review-carry-forward': {
    defaultEligible: false, credentials: ['codex', 'claude'], cost: 'high',
    reason: 'Were going to try to make sure that you dont get caught up in this Phase1/2 Ill evaluate it',
  },
  'review-proof-boundary': {
    defaultEligible: false, credentials: ['codex'], cost: 'high',
    reason: 'Luna Max evaluating the explicit selection to compare the boundary of evidence of the judgment',
  },
  'adjudication-scope': {
    defaultEligible: false, credentials: ['claude', 'codex'], cost: 'high',
    reason: 'English-English version of the actual output and scoring of both phases 3 Evaluating explicit selections compared to models',
  },
  'review-adjudication': {
    defaultEligible: false,
    credentials: ['claude', 'codex'],
    cost: 'high',
    reason: 'Existing 3 Cases and history 6 Types of English and bi-phases 27 Cases 3 Comparison by model. Comparison by method is evaluated by the correction plan side',
  },
  'review-adjudication-report': {
    defaultEligible: false,
    credentials: ['claude', 'codex'],
    cost: 'high',
    reason: '3 Both for model comparison CLI Require authentication and large execution frame',
  },
  'initial-review-external-identity-wiring': {
    defaultEligible: false,
    credentials: ['claude', 'codex'],
    cost: 'high',
    reason: '3 Both for model comparison CLI Require authentication and large execution frame',
  },
  'state-after-event-plan': {
    defaultEligible: false,
    credentials: ['claude', 'codex'],
    cost: 'high',
    reason: 'Claude Opus and Codex Luna Include production-condition Were going to have to compare the plan',
  },
  'state-after-event-plan-config': {
    defaultEligible: false,
    credentials: ['claude', 'codex'],
    cost: 'high',
    reason: 'Claude Opus and Codex Luna Include production-condition Comparing configuration change plans',
  },
  'state-after-event-testing-review': {
    defaultEligible: false,
    credentials: ['claude', 'codex'],
    cost: 'high',
    reason: 'Claude Opus and Codex Luna Include production-condition of testing-review Comparing',
  },
  'state-after-event-write-tests': {
    defaultEligible: false,
    credentials: ['codex'],
    cost: 'standard',
    reason: 'mutable artifact assertion  Codex SDK of workspace-write Run with',
  },
  'review-adjudication-binding': {
    defaultEligible: false,
    credentials: ['claude', 'codex'],
    cost: 'high',
    reason: '3 Both for model comparison CLI Require authentication and large execution frame',
  },
  'fix-verification-scope': {
    defaultEligible: false, credentials: ['claude', 'codex'], cost: 'high',
    reason: 'Comparison between the scope of correction and the resulting relationship with independent verification',
  },
  'fix-verification-current-diff-regression': {
    defaultEligible: false, credentials: ['claude', 'codex'], cost: 'high',
    reason: 'Comparison of the withdrawal by the modification difference in independent verification',
  },
  'fix-verification-preserved-condition': {
    defaultEligible: false, credentials: ['claude', 'codex'], cost: 'high',
    reason: 'Comparing the completion obligations of preserving existing contracts with independent verification',
  },
  'security-review-method': {
    defaultEligible: false,
    credentials: ['claude', 'codex'],
    cost: 'high',
    reason: '7 Cases 3 For measuring by model CLI Require authentication and large execution frame',
  },
  'security-threat-model': {
    defaultEligible: false,
    credentials: ['claude', 'codex'],
    cost: 'high',
    reason: '5 Cases 3 To compare with the model CLI I need authentication',
  },
  'secondary-platform-adjudication': {
    defaultEligible: false,
    credentials: ['claude', 'codex'],
    cost: 'high',
    reason: '14 Cases 3 To compare with the model CLI I need authentication',
  },
  'antipattern-wording-tests': {
    defaultEligible: false,
    credentials: ['claude', 'codex'],
    cost: 'standard',
    reason: 'Claude Opus and Codex Luna of 2 Both for model comparison CLI I need authentication',
  },
  'write-tests-default-priority': {
    defaultEligible: false,
    credentials: ['claude'],
    cost: 'standard',
    reason: 'Claude It requires explicit authentication to reproduce an individual accident',
  },
  'write-tests-default-priority-codex': {
    defaultEligible: false,
    credentials: ['codex'],
    cost: 'standard',
    reason: 'Claude express comparison of inherent accidents',
  },
};

const PREPARE_TARGET_OVERRIDES = {
  'implementation-value-boundary': ['publishing', 'packing', 'display', 'labels']
    .map((caseId) => `implementation-value-boundary-${caseId}`),
  'review-proportionality': ['ordinary', 'reconsider', 'open-normal', 'explicit-current'].flatMap((caseId) =>
    ['en'].map((language) => `review-proportionality-${caseId}-${language}`)),
  'review-carry-forward': ['carry', 'update'].flatMap((caseId) =>
    ['en'].map((language) => `review-adjudication-carry-forward-${caseId}-${language}`)),
  'adjudication-scope': ["adjudication-scope-input-local-en","adjudication-scope-input-external-en","adjudication-scope-local-condition-en","adjudication-scope-long-condition-en","adjudication-scope-quality-en","adjudication-scope-misdirected-evidence-en"],
  'review-adjudication': ['review-adjudication', 'repair-strategy'],
  'fix-plan-bounded-proof': ['fix-plan-bounded-proof', 'repair-strategy'],
  'adjudicator-no-fix': ADJUDICATOR_TARGETS,
  ...Object.fromEntries(['spec-deviation-phase1', 'spec-deviation-summary'].map(name => [name,
    ['grounded', 'reinterpretation', 'ungrounded', 'clean', 'other-unmet'].flatMap(scenario =>
      ['en'].flatMap(language => ['generic', 'peer'].map(entry => `spec-deviation-${scenario}-${entry}-${language}`))),
  ])),
  'phase1-execution-log-handoff': [],
  'manager-work-split': [],
  'finding-realistic-premise': [
    'rt', 'rc', 'rq', 'ne', 'np', 'nb', 'at', 'ac', 'aq', 'ae', 'ap', 'ab',
    'vd1', 'vd2', 'vn1', 'vn2', 'pd1',
  ].map((caseId) => `finding-realistic-premise-${caseId}`),
  'fix-verification-applicable-inputs': ['f1', 'f2', 'f3', 'r1', 'r2', 'n1', 'n2', 'n3', 'n4', 'n5', 'a1', 'a2', 'a3', 'a4']
    .map((caseId) => `fix-verification-applicable-inputs-${caseId}`),
  'review-adjudication-applicable-inputs': ['a1', 'a2', 'a3', 'a4']
    .map((caseId) => `review-adjudication-applicable-inputs-${caseId}`),
  'finding-premise-scope': ['rv1', 'rv2', 'rn1', 'rn2', 'pl1', 'pn1']
    .map((caseId) => `finding-premise-scope-${caseId}`),
  'security-threat-model': ['a1', 'a2', 'a3', 'a4', 'a5']
    .map((caseId) => `security-threat-model-${caseId}`),
  'secondary-platform-adjudication': [
    ...Array.from({ length: 13 }, (_, index) =>
      `secondary-platform-adjudication-b${index + 1}`),
    'secondary-platform-adjudication-c1',
  ],
  'review-external-confirmation': [
    'review-external-confirmation-runtime',
    'review-external-confirmation-webhook',
    'review-external-confirmation-human-approval',
    'review-external-confirmation-partial-repair',
    'review-external-confirmation-local-unrun',
    'review-external-confirmation-stale-success',
    'review-external-confirmation-code-failure',
    'review-external-confirmation-ungrounded',
    'review-external-confirmation-service-outage',
    'review-external-confirmation-basis-not-applicable',
  ],
  'supervise-external-confirmation': [
    'supervise-external-confirmation-generic',
    'supervise-external-confirmation-peer',
    'supervise-external-confirmation-missing-basis',
    'supervise-external-confirmation-incomplete-verification',
    'supervise-external-confirmation-basis-not-applicable',
  ],
  'replan-external-confirmation': [
    'replan-external-confirmation-handoff',
    'replan-external-confirmation-basis-not-applicable',
  ],
  'interactive-topic-boundary': [],
  'completion-scope-structured': [],
  'phase3-follow-input': [],
  'write-tests-routing': [],
  'remediation-evidence': [],
  'fix-verifier-model-matrix': ['fix-verifier-state-closure'],
  'fix-verifier-routing-model-matrix': ['fix-verifier-state-routing'],
  'completion-scope-routing': [],
  'evidence-judgment': [],
  coding: ['coding-review'],
  arch: ['arch-review'],
  antipattern: ['antipattern-review'],
  'antipattern-wording-tests': ['antipattern-review'],
  frontend: ['frontend-review', 'frontend-review-react'],
  'frontend-opus': ['frontend-review', 'frontend-review-react'],
  cqrs: ['cqrs-review'],
  'frontend-coder': ['frontend-implement'],
  'frontend-mediator-review': ['good', 'bad', 'bad2', 'good-hook'].map(variant => `frontend-mediator-review-${variant}`),
  'frontend-mediator-coder': ['frontend-mediator-implement'],
  'cqrs-coder': ['cqrs-implement'],
  'fix-loop-convergence': [],
  'final-readiness-preservation': ['final-readiness-supervision-phase2'],
  'review-adjudication-report': ['review-adjudication-phase2'],
  'task-instruction-gherkin': [],
};

export function discoverPromptEvalConfigs(rootDir = evalDir) {
  const configs = new Map();

  function visit(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        visit(path);
        continue;
      }
      if (!entry.isFile() || !/\.ya?ml$/.test(entry.name) || entry.name.startsWith('.manager-filter-')) continue;

      const name = basename(entry.name).replace(/\.ya?ml$/, '');
      const config = relative(rootDir, path).split(sep).join('/');
      if (configs.has(name)) {
        throw new Error(
          `Prompt eval suite name duplicated: ${name} (${configs.get(name)}, ${config})`,
        );
      }
      configs.set(name, config);
    }
  }

  visit(join(rootDir, 'agents'));
  visit(join(rootDir, 'scenarios'));
  return [...configs.entries()]
    .map(([name, config]) => ({ name, config }))
    .sort((left, right) => left.name.localeCompare(right.name));
}

function buildClassifications() {
  const classified = new Map();
  for (const { tier, reason, suites } of CLASSIFICATIONS) {
    for (const name of suites) {
      if (classified.has(name)) throw new Error(`Prompt eval suite classified twice: ${name}`);
      classified.set(name, { tier, reason });
    }
  }
  return classified;
}

const discoveredConfigs = discoverPromptEvalConfigs();
const discoveredNames = discoveredConfigs.map(({ name }) => name);
const classifications = buildClassifications();
const missing = discoveredNames.filter((name) => !classifications.has(name));
const stale = [...classifications.keys()].filter((name) => !discoveredNames.includes(name));
if (missing.length > 0 || stale.length > 0) {
  throw new Error(
    `Prompt eval registry mismatch. Unclassified: ${missing.join(', ') || '(none)'}; `
      + `missing configs: ${stale.join(', ') || '(none)'}`,
  );
}

export const PROMPT_EVAL_SUITES = Object.freeze(discoveredConfigs.map(({ name, config }) => {
  const classification = classifications.get(name);
  const execution = EXECUTION_OVERRIDES[name] ?? {
    defaultEligible: true,
    credentials: ['codex'],
    cost: 'standard',
    reason: 'Normal Codex prompt eval Run on a running condition',
  };
  return Object.freeze({
    name,
    config,
    ...classification,
    execution: Object.freeze(execution),
    prepareTargets: Object.freeze(PREPARE_TARGET_OVERRIDES[name] ?? [name]),
  });
}));

export function selectPromptEvalSuites({ names = [], tier } = {}) {
  if (names.length > 0) {
    return names.map((name) => {
      const suite = PROMPT_EVAL_SUITES.find((candidate) => candidate.name === name);
      if (suite === undefined) {
        throw new Error(
          `Unknown suite "${name}". Available: ${PROMPT_EVAL_SUITES.map(({ name: id }) => id).join(', ')}`,
        );
      }
      return suite;
    });
  }
  if (tier !== undefined) return PROMPT_EVAL_SUITES.filter((suite) => suite.tier === tier);
  return PROMPT_EVAL_SUITES.filter((suite) =>
    suite.tier === 'active' && suite.execution.defaultEligible);
}

export function promptEvalPrepareTargets(suites) {
  return [...new Set(suites.flatMap(({ prepareTargets }) => prepareTargets))];
}

export const PROMPT_EVAL_TIERS = Object.freeze(['active', 'retained']);
