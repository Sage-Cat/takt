import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import {
  createIsolatedEnv,
  updateIsolatedConfig,
  type IsolatedEnv,
} from '../helpers/isolated-env';
import { runTakt } from '../helpers/takt-runner';
import { createLocalRepo, type LocalRepo } from '../helpers/test-repo';
import { mkdirSync, writeFileSync } from 'node:fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

interface RunMetaJson {
  status: string;
  source_run_slug?: string;
  resume_artifacts?: string;
  current_step?: string;
  currentStep?: string;
}

function listRunSlugs(repoPath: string): string[] {
  const runsDir = join(repoPath, '.takt', 'runs');
  if (!existsSync(runsDir)) return [];
  return readdirSync(runsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
}

function readMeta(repoPath: string, slug: string): RunMetaJson {
  return JSON.parse(
    readFileSync(join(repoPath, '.takt', 'runs', slug, 'meta.json'), 'utf-8'),
  ) as RunMetaJson;
}

// We're going to go through all of these.
//
// Set the re-regulation of the border bug itself:
// After the report was written by the prodcers first-reviewer, we're going to have abbreviate.
// I'm not going to be able to do it again.
// If you don't inherit report/ inheritance, then {report: first-review. md} will be systematically impossible to solve.
describe('E2E: Resume inherits the source run report snapshot (mock)', () => {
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

  it('should resume the arbitrate step with the inherited report from the aborted run', () => {
    // We're going to have to return the value of the variable name.
    // Place workflow directly below the project to re-solve workflow
    // (copyWorkflowFixtureToRepo  e2e-fixtures can not be found under the distribution.
    const workflowPath = join(repo.path, '.takt', 'workflows', 'resume-arbitrate.yaml');
    mkdirSync(dirname(workflowPath), { recursive: true });
    writeFileSync(workflowPath, readFileSync(
      resolve(__dirname, '../fixtures/workflows/resume-arbitrate.yaml'),
    ));

    // First line: First-review wrote a report and provider failed at earlier.
    const firstRun = runTakt({
      args: [
        '--task', 'Resume inheritance repro',
        '--workflow', workflowPath,
        '--provider', 'mock',
      ],
      cwd: repo.path,
      env: {
        ...isolatedEnv.env,
        TAKT_MOCK_SCENARIO: resolve(__dirname, '../fixtures/scenarios/resume-arbitrate-first.json'),
      },
      timeout: 240_000,
    });
    expect(firstRun.exitCode).not.toBe(0);

    const firstSlugs = listRunSlugs(repo.path);
    expect(firstSlugs.length).toBe(1);
    const sourceSlug = firstSlugs[0]!;
    const sourceMeta = readMeta(repo.path, sourceSlug);
    expect(['aborted', 'failed']).toContain(sourceMeta.status);
    const sourceReport = join(repo.path, '.takt', 'runs', sourceSlug, 'reports', 'first-review.md');
    expect(existsSync(sourceReport)).toBe(true);
    const sourceReportContent = readFileSync(sourceReport, 'utf-8');

    // The second line: "takt resemination non-TTY" automatically selects the lead action query.
    // The location of the return is a pre-programmed step.
    const resumeRun = runTakt({
      args: ['resume'],
      cwd: repo.path,
      env: {
        ...isolatedEnv.env,
        TAKT_MOCK_SCENARIO: resolve(__dirname, '../fixtures/scenarios/resume-arbitrate-second.json'),
      },
      timeout: 240_000,
    });
    expect(resumeRun.exitCode).toBe(0);

    const newSlugs = listRunSlugs(repo.path).filter((slug) => slug !== sourceSlug);
    expect(newSlugs.length).toBe(1);
    const resumedSlug = newSlugs[0]!;
    const resumedMeta = readMeta(repo.path, resumedSlug);

    // The new run has a snapshot that inherits old runs 'reports / '.
    const inheritedReport = join(repo.path, '.takt', 'runs', resumedSlug, 'reports', 'first-review.md');
    expect(existsSync(inheritedReport)).toBe(true);
    expect(readFileSync(inheritedReport, 'utf-8')).toBe(sourceReportContent);

    // We're going to go through all of the elements in the list.
    // The inheritance file has been recorded.
    expect(resumedMeta.source_run_slug).toBe(sourceSlug);
    // The manifest is reserved name inside the reportshot.
    expect(resumedMeta.resume_artifacts).toBe(`.takt/runs/${resumedSlug}/reports/resume-artifacts.json`);
    const manifest = JSON.parse(readFileSync(
      join(repo.path, '.takt', 'runs', resumedSlug, 'reports', 'resume-artifacts.json'),
      'utf-8',
    )) as { sourceRunSlug: string; files: Array<{ path: string; sha256: string }> };
    expect(manifest.sourceRunSlug).toBe(sourceSlug);
    expect(manifest.files.some((file) => file.path === 'first-review.md')).toBe(true);

    // It was essentially impossible at v3-r4 to return and finish from the consomer himself.
    expect(resumedMeta.status).toBe('completed');
  }, 480_000);
});
