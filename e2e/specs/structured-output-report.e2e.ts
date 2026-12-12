import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import {
  createIsolatedEnv,
  updateIsolatedConfig,
  type IsolatedEnv,
} from '../helpers/isolated-env';
import { runTakt } from '../helpers/takt-runner';
import { createLocalRepo, type LocalRepo } from '../helpers/test-repo';
import { copyWorkflowFixtureToRepo } from '../helpers/local-workflow-fixture';
import { readSessionRecords } from '../helpers/session-log';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const PHASE1_STRUCTURED_JSON = '{"status":"COMPLETE"}';

/**
 * E2E: `structured_output`  `output_contracts.report` It’s a joint operation issue #1242).
 *
 * We're going to have to do this in a different way.
 * It's going to be a permanent step in the release gate.
 *
 * mock provider  outputSchema ignore scenario  content to keep it
 * This is a word that's not a red guard when you remove the fix.
 * (Scrc/ testes_report-precided-output-report. test.ts)
 * So if you have a list of all the links that you're going to have, then you're going to have to have a union that's actually running with the real cl.
 * See if the transition works.
 */
// We're going to go through all of these.
describe('E2E: structured_output + report output contract (mock)', () => {
  let isolatedEnv: IsolatedEnv;
  let repo: LocalRepo;

  beforeEach(() => {
    isolatedEnv = createIsolatedEnv();
    updateIsolatedConfig(isolatedEnv.taktDir, {
      provider: 'mock',
    });
    repo = createLocalRepo();
  });

  afterEach(() => {
    try { repo.cleanup(); } catch { /* best-effort */ }
    try { isolatedEnv.cleanup(); } catch { /* best-effort */ }
  });

  it('should write the Phase 2 Markdown report and route on the Phase 1 structured output', () => {
    const workflowPath = copyWorkflowFixtureToRepo(
      repo.path,
      resolve(__dirname, '../fixtures/workflows/structured-output-report.yaml'),
    );
    const schemasDir = join(repo.path, '.takt', 'schemas');
    mkdirSync(schemasDir, { recursive: true });
    copyFileSync(
      resolve(__dirname, '../fixtures/schemas/e2e-researcher-status.json'),
      join(schemasDir, 'e2e-researcher-status.json'),
    );
    const scenarioPath = resolve(__dirname, '../fixtures/scenarios/structured-output-report.json');

    const result = runTakt({
      args: [
        '--task', 'Run the structured_output plus Markdown report reproduction test.',
        '--workflow', workflowPath,
        '--provider', 'mock',
      ],
      cwd: repo.path,
      env: {
        ...isolatedEnv.env,
        TAKT_MOCK_SCENARIO: scenarioPath,
      },
      timeout: 240_000,
    });

    if (result.exitCode !== 0) {
      console.log('=== STDOUT ===\n', result.stdout);
      console.log('=== STDERR ===\n', result.stderr);
    }
    expect(result.exitCode).toBe(0);

    const runsDir = join(repo.path, '.takt', 'runs');
    const runDirs = readdirSync(runsDir).sort();
    expect(runDirs.length).toBeGreaterThan(0);
    const latestRun = runDirs[runDirs.length - 1]!;
    const reportPath = join(runsDir, latestRun, 'reports', 'repro.md');

    expect(existsSync(reportPath)).toBe(true);
    const report = readFileSync(reportPath, 'utf-8');
    expect(report).not.toContain(PHASE1_STRUCTURED_JSON);

    // (Passe 1's modified output when modified.researcher.status = "COMPLETE")
    // When unity is recorded as auto_select.
    const records = readSessionRecords(repo.path);
    expect(records.find((r) => r.type === 'workflow_complete')).toBeDefined();
    const stepComplete = records.find((r) => r.type === 'step_complete');
    expect(stepComplete).toBeDefined();
    expect(stepComplete?.matchedRuleMethod).toBe('auto_select');
    expect(stepComplete?.matchedRuleIndex).toBe(0);
  }, 240_000);
});
