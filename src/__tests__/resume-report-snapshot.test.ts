/**
 * The next thing I want you to do is take a look at the video.
 * A combined test using a real file.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createHash, webcrypto } from 'node:crypto';

// We're going to have to do this in the next couple of videos.
// Hooke. It's established that it's going to pass to the real fs.
const fsControl = vi.hoisted(() => ({
  failRenameToPredicate: undefined as ((dest: string) => boolean) | undefined,
  emptyReaddirOncePath: undefined as string | undefined,
  failRmForPrefix: undefined as string | undefined,
  failedRmPaths: [] as string[],
  failLstatForPath: undefined as string | undefined,
  beforeOpenPath: undefined as string | undefined,
  beforeOpen: undefined as (() => void) | undefined,
  beforeReaddirPath: undefined as string | undefined,
  beforeReaddir: undefined as (() => void) | undefined,
}));

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    open: (async (path: Parameters<typeof actual.open>[0], ...args: unknown[]) => {
      if (fsControl.beforeOpenPath === String(path)) {
        fsControl.beforeOpenPath = undefined;
        const beforeOpen = fsControl.beforeOpen;
        fsControl.beforeOpen = undefined;
        beforeOpen?.();
      }
      return Reflect.apply(actual.open, actual, [path, ...args]) as ReturnType<typeof actual.open>;
    }) as typeof actual.open,
    lstat: (async (path: Parameters<typeof actual.lstat>[0], options?: Parameters<typeof actual.lstat>[1]) => {
      if (fsControl.failLstatForPath === String(path)) {
        const error = new Error(`permission denied: ${String(path)}`) as NodeJS.ErrnoException;
        error.code = 'EACCES';
        throw error;
      }
      return actual.lstat(path, options as never);
    }) as typeof actual.lstat,
    rename: (async (src: Parameters<typeof actual.rename>[0], dest: Parameters<typeof actual.rename>[1]) => {
      if (fsControl.failRenameToPredicate?.(String(dest))) {
        throw new Error(`injected rename failure: ${String(dest)}`);
      }
      return actual.rename(src, dest);
    }) as typeof actual.rename,
    rm: (async (path: Parameters<typeof actual.rm>[0], options?: Parameters<typeof actual.rm>[1]) => {
      if (fsControl.failRmForPrefix !== undefined && String(path).startsWith(fsControl.failRmForPrefix)) {
        fsControl.failedRmPaths.push(String(path));
        throw new Error(`injected rm failure: ${String(path)}`);
      }
      return actual.rm(path, options);
    }) as typeof actual.rm,
    readdir: (async (path: Parameters<typeof actual.readdir>[0], options?: unknown) => {
      if (fsControl.beforeReaddirPath === String(path)) {
        fsControl.beforeReaddirPath = undefined;
        fsControl.beforeReaddir?.();
      }
      if (fsControl.emptyReaddirOncePath !== undefined && String(path) === fsControl.emptyReaddirOncePath) {
        fsControl.emptyReaddirOncePath = undefined;
        return [];
      }
      return (actual.readdir as (p: unknown, o?: unknown) => unknown)(path, options);
    }) as typeof actual.readdir,
  };
});

import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  cleanupResumeReportSnapshots,
  inheritResumeReportSnapshot,
  readResumeReportSnapshotManifest,
  RESUME_ARTIFACTS_FILE_NAME,
  ResumeReportSnapshotSourceError,
} from '../core/workflow/run/resume-report-snapshot.js';
import { buildRunPaths, buildRunPathsFromRunsDirectory } from '../core/workflow/run/run-paths.js';
import { writeReportFile } from '../core/workflow/report-writer.js';

const TEST_TMPDIR = realpathSync(tmpdir());

function sha256(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex');
}

describe('inheritResumeReportSnapshot', () => {
  let cwd: string;

  beforeEach(() => {
    fsControl.failRenameToPredicate = undefined;
    fsControl.emptyReaddirOncePath = undefined;
    fsControl.failRmForPrefix = undefined;
    fsControl.failedRmPaths.length = 0;
    fsControl.failLstatForPath = undefined;
    fsControl.beforeOpenPath = undefined;
    fsControl.beforeOpen = undefined;
    fsControl.beforeReaddirPath = undefined;
    fsControl.beforeReaddir = undefined;
    cwd = mkdtempSync(join(TEST_TMPDIR, 'takt-resume-snapshot-'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fsControl.failRenameToPredicate = undefined;
    fsControl.emptyReaddirOncePath = undefined;
    fsControl.failRmForPrefix = undefined;
    fsControl.failedRmPaths.length = 0;
    fsControl.failLstatForPath = undefined;
    fsControl.beforeOpenPath = undefined;
    fsControl.beforeOpen = undefined;
    fsControl.beforeReaddirPath = undefined;
    fsControl.beforeReaddir = undefined;
    rmSync(cwd, { recursive: true, force: true });
  });

  function expectNoLeftovers(targetSlug: string): void {
    const targetPaths = buildRunPaths(cwd, targetSlug);
    if (!existsSync(targetPaths.runRootAbs)) {
      return;
    }
    const leftovers = readdirSync(targetPaths.runRootAbs)
      .filter((name) => name.startsWith('.reports-inherit-tmp-') || name.includes(`${RESUME_ARTIFACTS_FILE_NAME}.tmp-`));
    expect(leftovers).toEqual([]);
  }

  async function captureError(operation: () => Promise<unknown>): Promise<Error> {
    try {
      await operation();
    } catch (error) {
      expect(error).toBeInstanceOf(Error);
      return error as Error;
    }
    throw new Error('Expected operation to throw');
  }

  function seedSourceRun(slug: string, files: Record<string, string>): void {
    const paths = buildRunPaths(cwd, slug);
    mkdirSync(paths.reportsAbs, { recursive: true });
    writeFileSync(join(paths.runRootAbs, 'meta.json'), '{}');
    for (const [rel, content] of Object.entries(files)) {
      const abs = join(paths.reportsAbs, rel);
      mkdirSync(join(abs, '..'), { recursive: true });
      writeFileSync(abs, content);
    }
  }

  function pauseNextDigest() {
    let release!: () => void;
    const paused = new Promise<void>((resolve) => { release = resolve; });
    let entered = false;
    const digest = webcrypto.subtle.digest.bind(webcrypto.subtle);
    vi.spyOn(webcrypto.subtle, 'digest').mockImplementationOnce(async (...args) => {
      entered = true;
      await paused;
      return digest(...args);
    });
    return { release, wait: () => vi.waitFor(() => expect(entered).toBe(true), { timeout: 1_000 }) };
  }

  it('inherits public work files and execution index and versions without filtering their contents', async () => {
    const files = {
      'plan.md': 'plan',
      'public/.takt-report-internal/review.md': 'public review',
      'agent-work/scratch.txt': 'agent work',
      '.takt-report-internal/executions/index.json': '{"version":1}',
      '.takt-report-internal/executions/versions/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/review.md': 'fixed review',
    };
    seedSourceRun('source-run', files);

    await inheritResumeReportSnapshot({ cwd, sourceRunSlug: 'source-run', targetRunSlug: 'target-run' });

    const reports = buildRunPaths(cwd, 'target-run').reportsAbs;
    for (const [path, content] of Object.entries(files)) {
      expect(readFileSync(join(reports, path), 'utf8')).toBe(content);
    }
  });

  it('keeps reports unpublished while asynchronous hashing is pending and publishes a complete snapshot afterwards', async () => {
    seedSourceRun('source-run', { 'plan.md': 'plan', 'nested/review.md': 'review' });
    const target = buildRunPaths(cwd, 'target-run');
    const paused = pauseNextDigest();
    const copying = Promise.resolve().then(() => inheritResumeReportSnapshot({
      cwd, sourceRunSlug: 'source-run', targetRunSlug: 'target-run',
    }));
    void copying.catch(() => {});
    try {
      await paused.wait();
      expect(readdirSync(target.runRootAbs).some((name) => name.startsWith('.reports-inherit-tmp-'))).toBe(true);
      expect(existsSync(target.reportsAbs)).toBe(false);
      expect(readResumeReportSnapshotManifest(cwd, 'target-run')).toBeUndefined();
      paused.release();
      const manifest = await copying;
      expect(readResumeReportSnapshotManifest(cwd, 'target-run')).toEqual(manifest);
      for (const entry of manifest.files) {
        const content = readFileSync(join(target.reportsAbs, entry.path));
        expect(entry.sha256).toBe(sha256(content));
        expect(entry.size).toBe(content.length);
      }
      expect(manifest.files.map((entry) => entry.path)).toEqual(['nested/review.md', 'plan.md']);
      expectNoLeftovers('target-run');
    } finally {
      paused.release();
      await Promise.allSettled([copying]);
    }
  });

  it.each([false, true])('retains active staging during cleanup and reclaims leftovers only after the copy ends (dedicated=%s)', async (dedicated) => {
    seedSourceRun('source-run', { 'plan.md': 'plan', 'nested/review.md': 'review' });
    const runsDirectory = dedicated ? join(cwd, 'state/runs') : undefined;
    if (runsDirectory !== undefined) {
      mkdirSync(join(cwd, 'state'));
      renameSync(join(cwd, '.takt/runs'), runsDirectory);
    }
    const target = runsDirectory === undefined ? buildRunPaths(cwd, 'target-run')
      : buildRunPathsFromRunsDirectory(runsDirectory, 'target-run');
    const paused = pauseNextDigest();
    const copying = inheritResumeReportSnapshot({ cwd, runsDirectory, sourceRunSlug: 'source-run', targetRunSlug: 'target-run' });
    void copying.catch(() => {});
    try {
      await paused.wait();
      const staging = join(target.runRootAbs, readdirSync(target.runRootAbs).find((name) => name.startsWith('.reports-inherit-tmp-'))!);
      const identity = statSync(staging);
      expect(await cleanupResumeReportSnapshots({ cwd, ...(runsDirectory === undefined ? {} : { runsDirectory }), runSlugs: ['target-run'] })).toEqual([]);
      expect(statSync(staging)).toMatchObject({ ino: identity.ino, dev: identity.dev });
      paused.release();
      await copying;
      expect(readFileSync(join(target.reportsAbs, 'plan.md'), 'utf8')).toBe('plan');
      const abandoned = join(target.runRootAbs, '.reports-inherit-tmp-finished');
      mkdirSync(abandoned);
      writeFileSync(join(abandoned, 'partial.md'), 'partial');
      expect(await cleanupResumeReportSnapshots({ cwd, ...(runsDirectory === undefined ? {} : { runsDirectory }), runSlugs: ['target-run'] })).toEqual(['target-run']);
      expect(existsSync(abandoned)).toBe(false);
      expect(readFileSync(join(target.reportsAbs, 'plan.md'), 'utf8')).toBe('plan');
    } finally { paused.release(); await Promise.allSettled([copying]); }
  });

  it('publishes complete snapshots for independent simultaneous inheritances', async () => {
    seedSourceRun('source-run', { 'plan.md': 'plan' });
    const paused = pauseNextDigest();
    const first = Promise.resolve().then(() => inheritResumeReportSnapshot({
      cwd, sourceRunSlug: 'source-run', targetRunSlug: 'target-a',
    }));
    void first.catch(() => {});
    try {
      await paused.wait();
      await inheritResumeReportSnapshot({ cwd, sourceRunSlug: 'source-run', targetRunSlug: 'target-b' });
      paused.release();
      await first;
      for (const slug of ['target-a', 'target-b']) {
        expect(readFileSync(join(buildRunPaths(cwd, slug).reportsAbs, 'plan.md'), 'utf8')).toBe('plan');
        expect(readResumeReportSnapshotManifest(cwd, slug)?.targetRunSlug).toBe(slug);
        expectNoLeftovers(slug);
      }
    } finally {
      paused.release();
      await Promise.allSettled([first]);
    }
  });

  it('preserves an active staging directory when another inheritance publishes the same target', async () => {
    seedSourceRun('source-a', { 'plan.md': 'plan from A' });
    seedSourceRun('source-b', { 'plan.md': 'plan from B' });
    const target = buildRunPaths(cwd, 'target-run');
    const paused = pauseNextDigest();
    const first = Promise.resolve().then(() => inheritResumeReportSnapshot({
      cwd, sourceRunSlug: 'source-a', targetRunSlug: 'target-run',
    }));
    void first.catch(() => {});
    try {
      await paused.wait();
      const name = readdirSync(target.runRootAbs).find((entry) => entry.startsWith('.reports-inherit-tmp-'));
      expect(name).toBeDefined();
      const staging = join(target.runRootAbs, name!);
      const identity = statSync(staging);
      const winner = await inheritResumeReportSnapshot({ cwd, sourceRunSlug: 'source-b', targetRunSlug: 'target-run' });
      expect(await cleanupResumeReportSnapshots({ cwd, runSlugs: ['target-run'] })).toEqual([]);
      expect(statSync(staging).ino).toBe(identity.ino);
      expect(statSync(staging).dev).toBe(identity.dev);
      paused.release();
      await expect(first).rejects.toThrow();
      expect(readFileSync(join(target.reportsAbs, 'plan.md'), 'utf8')).toBe('plan from B');
      expect(readResumeReportSnapshotManifest(cwd, 'target-run')).toEqual(winner);
      expectNoLeftovers('target-run');
    } finally {
      paused.release();
      await Promise.allSettled([first]);
    }
  });

  it('removes abandoned inheritance directories from source and target before completing resume', async () => {
    seedSourceRun('source-run', { 'plan.md': 'plan' });
    const roots = ['source-run', 'target-run'].map((slug) => buildRunPaths(cwd, slug).runRootAbs);
    const leftovers = roots.map((root) => join(root, '.reports-inherit-tmp-2147483647-abandoned'));
    for (const path of leftovers) {
      mkdirSync(join(path, 'nested'), { recursive: true });
      writeFileSync(join(path, 'nested', 'partial.md'), 'interrupted copy');
    }

    await cleanupResumeReportSnapshots({ cwd, runSlugs: ['source-run', 'target-run'] });
    await inheritResumeReportSnapshot({ cwd, sourceRunSlug: 'source-run', targetRunSlug: 'target-run' });

    for (const path of leftovers) expect(existsSync(path)).toBe(false);
    expect(readFileSync(join(buildRunPaths(cwd, 'target-run').reportsAbs, 'plan.md'), 'utf8')).toBe('plan');
    expect(readFileSync(join(buildRunPaths(cwd, 'source-run').reportsAbs, 'plan.md'), 'utf8')).toBe('plan');
    expectNoLeftovers('target-run');
  });

  it('does not follow a leftover inheritance symlink when cleaning abandoned copies', async () => {
    seedSourceRun('source-run', { 'plan.md': 'plan' });
    const outside = join(cwd, 'outside-staging');
    mkdirSync(outside);
    writeFileSync(join(outside, 'keep.md'), 'outside content');
    const link = join(buildRunPaths(cwd, 'source-run').runRootAbs, '.reports-inherit-tmp-2147483647-link');
    symlinkSync(outside, link, 'dir');

    await cleanupResumeReportSnapshots({ cwd, runSlugs: ['source-run'] });
    await inheritResumeReportSnapshot({ cwd, sourceRunSlug: 'source-run', targetRunSlug: 'target-run' });

    expect(existsSync(link)).toBe(false);
    expect(readFileSync(join(outside, 'keep.md'), 'utf8')).toBe('outside content');
    expect(readFileSync(join(buildRunPaths(cwd, 'target-run').reportsAbs, 'plan.md'), 'utf8')).toBe('plan');
  });

  it('cleans the retired run despite a live PID in its name and leaves an unrelated run untouched', async () => {
    seedSourceRun('source-run', { 'plan.md': 'plan' });
    const sourceRoot = buildRunPaths(cwd, 'source-run').runRootAbs;
    const live = join(buildRunPaths(cwd, 'another-task').runRootAbs, `.reports-inherit-tmp-${process.ppid}-live`);
    const abandoned = join(sourceRoot, `.reports-inherit-tmp-${process.ppid}-old`);
    for (const path of [live, abandoned]) {
      mkdirSync(path, { recursive: true });
      writeFileSync(join(path, 'partial.md'), 'partial');
    }

    await cleanupResumeReportSnapshots({ cwd, runSlugs: ['source-run', 'missing-run'] });
    await inheritResumeReportSnapshot({ cwd, sourceRunSlug: 'source-run', targetRunSlug: 'target-run' });

    expect(readFileSync(join(live, 'partial.md'), 'utf8')).toBe('partial');
    expect(existsSync(abandoned)).toBe(false);
    expect(readFileSync(join(buildRunPaths(cwd, 'target-run').reportsAbs, 'plan.md'), 'utf8')).toBe('plan');
  });

  it('propagates abandoned staging cleanup failure without publishing reports', async () => {
    seedSourceRun('source-run', { 'plan.md': 'plan' });
    const abandoned = join(buildRunPaths(cwd, 'source-run').runRootAbs, '.reports-inherit-tmp-2147483647-old');
    mkdirSync(abandoned);
    writeFileSync(join(abandoned, 'partial.md'), 'partial');
    fsControl.failRmForPrefix = abandoned;

    await expect(cleanupResumeReportSnapshots({ cwd, runSlugs: ['source-run'] }))
      .rejects.toThrow();

    expect(existsSync(buildRunPaths(cwd, 'target-run').reportsAbs)).toBe(false);
    expect(readFileSync(join(buildRunPaths(cwd, 'source-run').reportsAbs, 'plan.md'), 'utf8')).toBe('plan');
  });

  it('rejects a run root replaced during cleanup without deleting outside staging', async () => {
    seedSourceRun('source-run', { 'plan.md': 'plan' });
    const root = buildRunPaths(cwd, 'source-run').runRootAbs;
    const outside = join(cwd, 'outside');
    const staging = join(outside, '.reports-inherit-tmp-2147483647-old');
    mkdirSync(staging, { recursive: true });
    writeFileSync(join(staging, 'keep.md'), 'outside');
    fsControl.beforeReaddirPath = root;
    fsControl.beforeReaddir = () => {
      renameSync(root, `${root}-saved`);
      symlinkSync(outside, root, 'dir');
    };

    await expect(cleanupResumeReportSnapshots({ cwd, runSlugs: ['source-run'] }))
      .rejects.toThrow();

    expect(readFileSync(join(staging, 'keep.md'), 'utf8')).toBe('outside');
    expect(existsSync(buildRunPaths(cwd, 'target-run').reportsAbs)).toBe(false);
  });

  it('cleans staging after an asynchronous hash failure and permits another attempt', async () => {
    seedSourceRun('source-run', { 'plan.md': 'plan' });
    const failure = new Error('asynchronous hash failure');
    vi.spyOn(webcrypto.subtle, 'digest').mockRejectedValueOnce(failure);
    const options = { cwd, sourceRunSlug: 'source-run', targetRunSlug: 'target-run' };

    await expect(Promise.resolve().then(() => inheritResumeReportSnapshot(options))).rejects.toThrow(failure.message);

    expect(existsSync(buildRunPaths(cwd, 'target-run').reportsAbs)).toBe(false);
    expectNoLeftovers('target-run');
    await inheritResumeReportSnapshot(options);
    expect(readFileSync(join(buildRunPaths(cwd, 'target-run').reportsAbs, 'plan.md'), 'utf8')).toBe('plan');
    expect(readResumeReportSnapshotManifest(cwd, 'target-run')?.files).toHaveLength(1);
  });

  it('copies every file (nested dirs and versioned history included) with matching hashes', async () => {
    seedSourceRun('source-run', {
      'plan.md': 'the plan',
      'ai-antipattern-review-1st.md': 'first review',
      'ai-antipattern-review-1st.md.20260701T010101Z': 'older review',
      'nested/sub-report.md': 'nested report',
    });

    const manifest = await inheritResumeReportSnapshot({
      cwd,
      sourceRunSlug: 'source-run',
      targetRunSlug: 'target-run',
    });

    const targetReports = buildRunPaths(cwd, 'target-run').reportsAbs;
    expect(readFileSync(join(targetReports, 'plan.md'), 'utf-8')).toBe('the plan');
    expect(readFileSync(join(targetReports, 'ai-antipattern-review-1st.md'), 'utf-8')).toBe('first review');
    expect(readFileSync(join(targetReports, 'ai-antipattern-review-1st.md.20260701T010101Z'), 'utf-8')).toBe('older review');
    expect(readFileSync(join(targetReports, 'nested/sub-report.md'), 'utf-8')).toBe('nested report');

    expect(manifest.version).toBe(2);
    expect(manifest.sourceRunSlug).toBe('source-run');
    expect(manifest.targetRunSlug).toBe('target-run');
    expect(manifest.files.map((f) => f.path)).toEqual([
      'ai-antipattern-review-1st.md',
      'ai-antipattern-review-1st.md.20260701T010101Z',
      'nested/sub-report.md',
      'plan.md',
    ]);
    for (const entry of manifest.files) {
      const content = readFileSync(join(targetReports, entry.path));
      expect(entry.sha256).toBe(sha256(content));
      expect(entry.size).toBe(content.length);
    }

    // The manifest_SSOT is stored directly below the new run.
    const persisted = readResumeReportSnapshotManifest(cwd, 'target-run');
    expect(persisted).toEqual(manifest);
  });

  it('uses the supplied central runs directory for resume snapshots', async () => {
    const centralRunsDirectory = join(cwd, 'central-state', 'runs');
    const sourcePaths = buildRunPathsFromRunsDirectory(centralRunsDirectory, 'source-run');
    mkdirSync(sourcePaths.reportsAbs, { recursive: true });
    writeFileSync(join(sourcePaths.reportsAbs, 'plan.md'), 'central plan');

    const manifest = await inheritResumeReportSnapshot({
      cwd,
      runsDirectory: centralRunsDirectory,
      sourceRunSlug: 'source-run',
      targetRunSlug: 'target-run',
    });

    const targetPaths = buildRunPathsFromRunsDirectory(centralRunsDirectory, 'target-run');
    expect(readFileSync(join(targetPaths.reportsAbs, 'plan.md'), 'utf8')).toBe('central plan');
    expect(existsSync(join(cwd, '.takt', 'runs', 'target-run'))).toBe(false);
    expect(readResumeReportSnapshotManifest(cwd, 'target-run', centralRunsDirectory)).toEqual(manifest);
  });

  it('does not inherit internal or reserved report paths', async () => {
    seedSourceRun('source-run', {
      'plan.md': 'the plan',
      '.takt-report-internal/history/private.json': 'internal history',
      '.takt-report-internal/locks/private.lock': 'internal lock',
      '.TAKT-REPORT-INTERNAL/history/case-private.json': 'case internal history',
      'resume-artifacts.json': 'old manifest',
      'nested/Resume-Artifacts.JSON': 'nested internal manifest',
    });

    const manifest = await inheritResumeReportSnapshot({
      cwd,
      sourceRunSlug: 'source-run',
      targetRunSlug: 'target-run',
    });

    const targetReports = buildRunPaths(cwd, 'target-run').reportsAbs;
    expect(manifest.files.map((entry) => entry.path)).toEqual(['plan.md']);
    expect(existsSync(join(targetReports, '.takt-report-internal'))).toBe(false);
    expect(existsSync(join(targetReports, '.TAKT-REPORT-INTERNAL'))).toBe(false);
    expect(existsSync(join(targetReports, 'nested', 'Resume-Artifacts.JSON'))).toBe(false);
    expect(readResumeReportSnapshotManifest(cwd, 'target-run')).toEqual(manifest);
  });

  it('inherits a same-name internal directory nested under a public directory', async () => {
    const path = 'public/.takt-report-internal/review.md';
    seedSourceRun('source-run', { [path]: 'public review' });

    const manifest = await inheritResumeReportSnapshot({ cwd, sourceRunSlug: 'source-run', targetRunSlug: 'target-run' });

    expect(readFileSync(join(buildRunPaths(cwd, 'target-run').reportsAbs, path), 'utf-8')).toBe('public review');
    expect(manifest.files.map((entry) => entry.path)).toEqual([path]);
  });

  it('leaves the source run untouched', async () => {
    seedSourceRun('source-run', { 'plan.md': 'the plan' });
    const sourceReports = buildRunPaths(cwd, 'source-run').reportsAbs;
    const before = readdirSync(sourceReports).sort();

    await inheritResumeReportSnapshot({ cwd, sourceRunSlug: 'source-run', targetRunSlug: 'target-run' });

    expect(readdirSync(sourceReports).sort()).toEqual(before);
    expect(readFileSync(join(sourceReports, 'plan.md'), 'utf-8')).toBe('the plan');
  });

  it('keeps inherited reports private without widening a read-only source file', async () => {
    seedSourceRun('source-run', { 'private-review.md': 'sensitive review' });
    const sourceReport = join(
      buildRunPaths(cwd, 'source-run').reportsAbs,
      'private-review.md',
    );
    chmodSync(sourceReport, 0o400);

    await inheritResumeReportSnapshot({ cwd, sourceRunSlug: 'source-run', targetRunSlug: 'target-run' });

    const targetReports = buildRunPaths(cwd, 'target-run').reportsAbs;
    expect(readFileSync(join(targetReports, 'private-review.md'), 'utf-8')).toBe('sensitive review');
    // So let's look at this.
    // The mode is only tested by the POSIX runner.
    if (process.platform !== 'win32') {
      expect(statSync(targetReports).mode & 0o777).toBe(0o700);
      expect(statSync(join(targetReports, 'private-review.md')).mode & 0o777).toBe(0o400);
      expect(statSync(join(targetReports, RESUME_ARTIFACTS_FILE_NAME)).mode & 0o777).toBe(0o600);
    }
  });

  it('fails fast when the target reports directory is already non-empty', async () => {
    seedSourceRun('source-run', { 'plan.md': 'the plan' });
    const targetPaths = buildRunPaths(cwd, 'target-run');
    mkdirSync(targetPaths.reportsAbs, { recursive: true });
    writeFileSync(join(targetPaths.reportsAbs, 'existing.md'), 'do not clobber');

    const error = await captureError(() => inheritResumeReportSnapshot({
      cwd,
      sourceRunSlug: 'source-run',
      targetRunSlug: 'target-run',
    }));
    expect(error).not.toBeInstanceOf(ResumeReportSnapshotSourceError);
    expect(error.message).toMatch(/already has a non-empty reports directory/);
    expect(readFileSync(join(targetPaths.reportsAbs, 'existing.md'), 'utf-8')).toBe('do not clobber');
  });

  it('copies every regular report while recording file, directory and broken symlinks', async () => {
    seedSourceRun('source-run', { 'plan.md': 'the plan', 'nested/review.md': 'review', 'z-last.md': 'last' });
    const outside = join(cwd, 'outside-secret.md');
    writeFileSync(outside, 'secret');
    const sourceReports = buildRunPaths(cwd, 'source-run').reportsAbs;
    symlinkSync(outside, join(sourceReports, 'link.md'));
    const outsideDir = join(cwd, 'outside-dir');
    mkdirSync(outsideDir);
    writeFileSync(join(outsideDir, 'secret.md'), 'directory secret');
    symlinkSync(outsideDir, join(sourceReports, 'nested', 'directory-link'), 'dir');
    symlinkSync(join(cwd, 'missing'), join(sourceReports, 'nested', 'broken-link'));

    const manifest = await inheritResumeReportSnapshot({
      cwd,
      sourceRunSlug: 'source-run',
      targetRunSlug: 'target-run',
    });

    const targetPaths = buildRunPaths(cwd, 'target-run');
    expect(manifest.files.map((entry) => entry.path)).toEqual(['nested/review.md', 'plan.md', 'z-last.md']);
    for (const [path, content] of Object.entries({ 'plan.md': 'the plan', 'nested/review.md': 'review', 'z-last.md': 'last' })) {
      expect(readFileSync(join(targetPaths.reportsAbs, path), 'utf-8')).toBe(content);
    }
    const skippedPaths = ['link.md', 'nested/directory-link', 'nested/broken-link'];
    const persisted: unknown = JSON.parse(readFileSync(join(targetPaths.reportsAbs, RESUME_ARTIFACTS_FILE_NAME), 'utf-8'));
    expect(persisted).toHaveProperty('skippedEntries.length', skippedPaths.length);
    expect(persisted).toHaveProperty('skippedEntries', expect.arrayContaining(skippedPaths.map((path) => (
      expect.objectContaining({ path, reason: expect.any(String) })
    ))));
    expect(readResumeReportSnapshotManifest(cwd, 'target-run')).toEqual(persisted);
    for (const path of skippedPaths) expect(existsSync(join(targetPaths.reportsAbs, path))).toBe(false);
    expect(readFileSync(outside, 'utf-8')).toBe('secret');
    expectNoLeftovers('target-run');
  });

  it('rejects path-traversal style run slugs', async () => {
    seedSourceRun('source-run', { 'plan.md': 'the plan' });
    await expect(inheritResumeReportSnapshot({
      cwd,
      sourceRunSlug: '../escape',
      targetRunSlug: 'target-run',
    })).rejects.toThrow(/invalid source run slug/);
    await expect(inheritResumeReportSnapshot({
      cwd,
      sourceRunSlug: 'source-run',
      targetRunSlug: '../escape',
    })).rejects.toThrow(/invalid target run slug/);
  });

  it('does not publish a partial reports directory when a regular file read fails midway', async () => {
    seedSourceRun('source-run', {
      'a-first.md': 'copied before the failure',
      'z-last.md': 'copied after the failure',
    });
    const sourceReports = buildRunPaths(cwd, 'source-run').reportsAbs;
    fsControl.beforeOpenPath = join(sourceReports, 'z-last.md');
    fsControl.beforeOpen = () => {
      throw Object.assign(new Error('EACCES reading z-last.md'), { code: 'EACCES' });
    };

    await expect(inheritResumeReportSnapshot({
      cwd,
      sourceRunSlug: 'source-run',
      targetRunSlug: 'target-run',
    })).rejects.toThrow(/EACCES reading z-last.md/);

    const targetPaths = buildRunPaths(cwd, 'target-run');
    expect(existsSync(targetPaths.reportsAbs)).toBe(false);
    expect(existsSync(join(targetPaths.runRootAbs, RESUME_ARTIFACTS_FILE_NAME))).toBe(false);
    const leftovers = existsSync(targetPaths.runRootAbs)
      ? readdirSync(targetPaths.runRootAbs).filter((n) => n.startsWith('.reports-inherit-tmp-'))
      : [];
    expect(leftovers).toEqual([]);
  });

  it.skipIf(process.platform === 'win32')('skips a FIFO and records it while copying the surrounding regular reports', async () => {
    seedSourceRun('source-run', { 'a-first.md': 'first', 'z-last.md': 'last' });
    execFileSync('mkfifo', [join(buildRunPaths(cwd, 'source-run').reportsAbs, 'm-pipe')]);

    const manifest = await inheritResumeReportSnapshot({ cwd, sourceRunSlug: 'source-run', targetRunSlug: 'target-run' });

    const reports = buildRunPaths(cwd, 'target-run').reportsAbs;
    expect(readFileSync(join(reports, 'a-first.md'), 'utf-8')).toBe('first');
    expect(readFileSync(join(reports, 'z-last.md'), 'utf-8')).toBe('last');
    expect(existsSync(join(reports, 'm-pipe'))).toBe(false);
    expect(manifest.files.map((entry) => entry.path)).toEqual(['a-first.md', 'z-last.md']);
    expect(readResumeReportSnapshotManifest(cwd, 'target-run')).toHaveProperty('skippedEntries', [
      expect.objectContaining({ path: 'm-pipe', reason: expect.any(String) }),
    ]);
  });

  it('rejects a source run with no reports directory without publishing a snapshot', async () => {
    const sourcePaths = buildRunPaths(cwd, 'source-run');
    mkdirSync(sourcePaths.runRootAbs, { recursive: true });
    writeFileSync(join(sourcePaths.runRootAbs, 'meta.json'), '{}');

    await expect(inheritResumeReportSnapshot({ cwd, sourceRunSlug: 'source-run', targetRunSlug: 'target-run' })).rejects.toThrow();
    expect(existsSync(buildRunPaths(cwd, 'target-run').reportsAbs)).toBe(false);
    expectNoLeftovers('target-run');
  });

  it('produces an empty snapshot with a manifest when the source reports directory exists and is empty', async () => {
    seedSourceRun('source-run', {});

    const manifest = await inheritResumeReportSnapshot({
      cwd,
      sourceRunSlug: 'source-run',
      targetRunSlug: 'target-run',
    });

    expect(manifest.files).toEqual([]);
    const targetReports = buildRunPaths(cwd, 'target-run').reportsAbs;
    expect(existsSync(targetReports)).toBe(true);
    // We're going to use the empty directory, but we're going to use the empty directory.
    // The "open" window doesn't exist.
    expect(readdirSync(targetReports)).toEqual([RESUME_ARTIFACTS_FILE_NAME]);
    expect(readResumeReportSnapshotManifest(cwd, 'target-run')?.files).toEqual([]);
  });

  it('fails when the source run does not exist (no ancestor fallback)', async () => {
    const error = await captureError(() => inheritResumeReportSnapshot({
      cwd,
      sourceRunSlug: 'missing-run',
      targetRunSlug: 'target-run',
    }));
    expect(error).toBeInstanceOf(ResumeReportSnapshotSourceError);
    expect(error.message).toMatch(/source run "missing-run" does not exist/);
  });

  it('propagates source reports access failures without publishing an empty snapshot', async () => {
    seedSourceRun('source-run', { 'plan.md': 'the plan' });
    const sourceReports = buildRunPaths(cwd, 'source-run').reportsAbs;
    fsControl.failLstatForPath = sourceReports;

    const error = await captureError(() => inheritResumeReportSnapshot({
      cwd,
      sourceRunSlug: 'source-run',
      targetRunSlug: 'target-run',
    }));
    expect(error).toBeInstanceOf(ResumeReportSnapshotSourceError);
    expect(error.message).toMatch(/permission denied/);
    expect(error.cause).toBeInstanceOf(Error);
    expect((error.cause as Error).message).toMatch(/permission denied/);

    expect(existsSync(buildRunPaths(cwd, 'target-run').reportsAbs)).toBe(false);
  });

  it('propagates a corrupt manifest instead of treating it as absent', () => {
    const reports = buildRunPaths(cwd, 'source-run').reportsAbs;
    mkdirSync(reports, { recursive: true });
    writeFileSync(join(reports, RESUME_ARTIFACTS_FILE_NAME), '{not-json');

    expect(() => readResumeReportSnapshotManifest(cwd, 'source-run')).toThrow(SyntaxError);
  });

  it('accepts a version 2 manifest without resume report consumers', () => {
    const reports = buildRunPaths(cwd, 'target-run').reportsAbs;
    mkdirSync(reports, { recursive: true });
    writeFileSync(join(reports, RESUME_ARTIFACTS_FILE_NAME), JSON.stringify({
      version: 2,
      sourceRunSlug: 'source-run',
      targetRunSlug: 'target-run',
      createdAt: '2026-07-17T00:00:00.000Z',
      files: [],
    }));

    expect(readResumeReportSnapshotManifest(cwd, 'target-run')).toEqual(expect.objectContaining({
      version: 2,
      sourceRunSlug: 'source-run',
      targetRunSlug: 'target-run',
      createdAt: '2026-07-17T00:00:00.000Z',
      files: [],
      resumeReportConsumers: [],
    }));
  });

  it.each([
    ['empty object', {}],
    ['null root', null],
    ['array root', []],
    ['missing fields', { version: 1 }],
    ['wrong version', { version: 3, sourceRunSlug: 'source-run', targetRunSlug: 'target-run', createdAt: '2026-07-17T00:00:00.000Z', files: [] }],
    ['target slug mismatch', { version: 1, sourceRunSlug: 'source-run', targetRunSlug: 'other-run', createdAt: '2026-07-17T00:00:00.000Z', files: [] }],
    ['same source and target slug', { version: 1, sourceRunSlug: 'target-run', targetRunSlug: 'target-run', createdAt: '2026-07-17T00:00:00.000Z', files: [] }],
    ['non-canonical ISO timestamp', { version: 1, sourceRunSlug: 'source-run', targetRunSlug: 'target-run', createdAt: '2026-07-17 00:00:00Z', files: [] }],
    ['normalized invalid calendar date', { version: 1, sourceRunSlug: 'source-run', targetRunSlug: 'target-run', createdAt: '2026-02-30T00:00:00.000Z', files: [] }],
    ['invalid file entry', { version: 1, sourceRunSlug: 'source-run', targetRunSlug: 'target-run', createdAt: '2026-07-17T00:00:00.000Z', files: [{ path: '../escape.md', size: -1, sha256: 'bad' }] }],
    ['internal file entry', { version: 1, sourceRunSlug: 'source-run', targetRunSlug: 'target-run', createdAt: '2026-07-17T00:00:00.000Z', files: [{ path: '.takt-report-internal/history/review.md', size: 0, sha256: '0'.repeat(64) }] }],
    ['extra root field', { version: 1, sourceRunSlug: 'source-run', targetRunSlug: 'target-run', createdAt: '2026-07-17T00:00:00.000Z', files: [], extra: true }],
  ])('rejects a semantically invalid manifest: %s', (_name, manifest) => {
    const reports = buildRunPaths(cwd, 'target-run').reportsAbs;
    mkdirSync(reports, { recursive: true });
    writeFileSync(join(reports, RESUME_ARTIFACTS_FILE_NAME), JSON.stringify(manifest));

    expect(() => readResumeReportSnapshotManifest(cwd, 'target-run')).toThrow(/Resume report snapshot: manifest/);
  });

  it('keeps chained resumes A -> B -> C inheriting only from the direct parent', async () => {
    seedSourceRun('run-a', { 'plan.md': 'plan from A' });
    await inheritResumeReportSnapshot({ cwd, sourceRunSlug: 'run-a', targetRunSlug: 'run-b' });

    // B updates the report in his own execution.
    const runBReports = buildRunPaths(cwd, 'run-b').reportsAbs;
    writeReportFile(runBReports, 'plan.md', 'plan updated by B');
    writeReportFile(runBReports, 'review.md', 'review from B');

    const manifest = await inheritResumeReportSnapshot({ cwd, sourceRunSlug: 'run-b', targetRunSlug: 'run-c' });

    const runCReports = buildRunPaths(cwd, 'run-c').reportsAbs;
    // (C is not the content of the C-A inherits the update on B.)
    expect(readFileSync(join(runCReports, 'plan.md'), 'utf-8')).toBe('plan updated by B');
    expect(readFileSync(join(runCReports, 'review.md'), 'utf-8')).toBe('review from B');
    expect(manifest.sourceRunSlug).toBe('run-b');
    // The internal history that was averted by the B's overwritten will not inherit run.
    const historyFiles = manifest.files.filter((f) => (
      f.path.includes('/writer/plan.md.')
    ));
    expect(historyFiles.length).toBe(0);
    expect(existsSync(join(runCReports, '.takt-report-internal'))).toBe(false);
    // We're going to have to make sure that we're not going to copy it.
    // C does not appear in manifest. files. Manifest in reports is his own.
    expect(manifest.files.some((f) => f.path === 'resume-artifacts.json')).toBe(false);
    expect(readResumeReportSnapshotManifest(cwd, 'run-c')?.sourceRunSlug).toBe('run-b');
  });

  it('keeps parallel resumes from the same source independent', async () => {
    seedSourceRun('source-run', { 'plan.md': 'shared plan' });

    const manifestB = await inheritResumeReportSnapshot({ cwd, sourceRunSlug: 'source-run', targetRunSlug: 'target-b' });
    const manifestC = await inheritResumeReportSnapshot({ cwd, sourceRunSlug: 'source-run', targetRunSlug: 'target-c' });

    const reportsB = buildRunPaths(cwd, 'target-b').reportsAbs;
    const reportsC = buildRunPaths(cwd, 'target-c').reportsAbs;
    writeFileSync(join(reportsB, 'plan.md'), 'mutated by B');
    expect(readFileSync(join(reportsC, 'plan.md'), 'utf-8')).toBe('shared plan');
    expect(readFileSync(join(buildRunPaths(cwd, 'source-run').reportsAbs, 'plan.md'), 'utf-8')).toBe('shared plan');
    expect(manifestB.files).toEqual(manifestC.files);
  });

  it('versions inherited files into history when the new run regenerates them', async () => {
    seedSourceRun('source-run', { 'plan.md': 'inherited plan' });
    await inheritResumeReportSnapshot({ cwd, sourceRunSlug: 'source-run', targetRunSlug: 'target-run' });

    const targetReports = buildRunPaths(cwd, 'target-run').reportsAbs;
    writeReportFile(targetReports, 'plan.md', 'regenerated plan');

    expect(readFileSync(join(targetReports, 'plan.md'), 'utf-8')).toBe('regenerated plan');
    expect(readFileSync(join(buildRunPaths(cwd, 'source-run').reportsAbs, 'plan.md'), 'utf8')).toBe('inherited plan');
    const planStreamId = sha256([
      'filesystem-report',
      join(targetReports, 'plan.md'),
    ].join('\0'));
    const historyDir = join(
      targetReports,
      '.takt-report-internal',
      'history',
      planStreamId,
      'writer',
    );
    const history = readdirSync(historyDir).filter((name) => name.startsWith('plan.md.'));
    expect(history.length).toBe(1);
    expect(readFileSync(join(historyDir, history[0]!), 'utf-8')).toBe('inherited plan');
  });

  // Subtitles: @marlonrock1986
  // The second layer of defense to reject with a clear error.
  it('rejects writing a report with the reserved manifest name at the writer boundary', () => {
    const reportsDir = join(cwd, 'reports');
    mkdirSync(reportsDir, { recursive: true });
    for (const name of ['resume-artifacts.json', 'sub/resume-artifacts.json']) {
      expect(() => writeReportFile(reportsDir, name, 'content')).toThrow(/reserved internal file/);
    }
    expect(() => writeReportFile(reportsDir, 'sub\\Resume-Artifacts.JSON', 'content'))
      .toThrow(/non-canonical path separator/);
    expect(() => writeReportFile(reportsDir, ' Resume-Artifacts.JSON ', 'content'))
      .toThrow(/leading or trailing whitespace/);
    expect(() => writeReportFile(
      reportsDir,
      '.takt-report-internal/history/review.md',
      'content',
    )).toThrow(/internal report namespace/);
    expect(() => writeReportFile(
      reportsDir,
      '.takt-report-internal\\history\\review.md',
      'content',
    )).toThrow(/non-canonical path separator/);
    for (const name of [
      './.takt-report-internal/history/review.md',
      'public/../.takt-report-internal/history/review.md',
    ]) {
      expect(() => writeReportFile(reportsDir, name, 'content')).toThrow(/dot path segment/);
    }
    expect(() => writeReportFile(reportsDir, 'nested/../../outside.md', 'content'))
      .toThrow(/not a valid report-relative path/);
    // You can write your normal name as it is.
    expect(() => writeReportFile(reportsDir, 'normal-report.md', 'content')).not.toThrow();
  });

  it('rejects replacing a symlink report without changing its external target', () => {
    const reportsDir = join(cwd, 'reports');
    const outside = join(cwd, 'outside-report.md');
    mkdirSync(reportsDir);
    writeFileSync(outside, 'outside content');
    symlinkSync(outside, join(reportsDir, 'review.md'));

    expect(() => writeReportFile(reportsDir, 'review.md', 'replacement'))
      .toThrow(/not a regular file/);

    expect(readFileSync(outside, 'utf-8')).toBe('outside content');
    expect(lstatSync(join(reportsDir, 'review.md')).isSymbolicLink()).toBe(true);
  });

  // This is a bit of a trick question.
  // It will copy the external directory whole.
  it('rejects a source reports path that is itself a symlink', async () => {
    const sourcePaths = buildRunPaths(cwd, 'source-run');
    mkdirSync(sourcePaths.runRootAbs, { recursive: true });
    writeFileSync(join(sourcePaths.runRootAbs, 'meta.json'), '{}');
    const outsideDir = join(cwd, 'outside-dir');
    mkdirSync(outsideDir, { recursive: true });
    writeFileSync(join(outsideDir, 'secret.md'), 'outside secret');
    symlinkSync(outsideDir, sourcePaths.reportsAbs);

    await expect(inheritResumeReportSnapshot({
      cwd,
      sourceRunSlug: 'source-run',
      targetRunSlug: 'target-run',
    })).rejects.toThrow(/reports path is a symlink/);

    expect(existsSync(buildRunPaths(cwd, 'target-run').reportsAbs)).toBe(false);
    expectNoLeftovers('target-run');
  });

  it('rejects a target run root symlink without writing outside the workspace', async () => {
    seedSourceRun('source-run', { 'review.md': 'review' });
    const outsideTarget = join(cwd, 'outside-target');
    mkdirSync(outsideTarget);
    symlinkSync(outsideTarget, buildRunPaths(cwd, 'target-run').runRootAbs);

    await expect(inheritResumeReportSnapshot({
      cwd,
      sourceRunSlug: 'source-run',
      targetRunSlug: 'target-run',
    })).rejects.toThrow(/target run path contains a symlink/);

    expect(readdirSync(outsideTarget)).toEqual([]);
  });

  it('rejects a target ancestor symlink without creating the target outside the workspace', async () => {
    const taktDir = join(cwd, '.takt');
    const outsideRuns = join(cwd, 'outside-runs');
    mkdirSync(taktDir);
    mkdirSync(outsideRuns);
    symlinkSync(outsideRuns, join(taktDir, 'runs'));

    await expect(inheritResumeReportSnapshot({
      cwd,
      sourceRunSlug: 'source-run',
      targetRunSlug: 'target-run',
    })).rejects.toThrow(/target run path contains a symlink/);

    expect(readdirSync(outsideRuns)).toEqual([]);
  });

  // Code x 2 circuit judge:
  // The failure path only works when cleaning and touching the public state.
  // Not existed.
  describe('single-rename publish boundary', () => {
    it('publishes nothing when the reports rename fails', async () => {
      seedSourceRun('source-run', { 'plan.md': 'the plan' });
      const targetReports = buildRunPaths(cwd, 'target-run').reportsAbs;
      fsControl.failRenameToPredicate = (dest) => dest === targetReports;

      await expect(inheritResumeReportSnapshot({
        cwd,
        sourceRunSlug: 'source-run',
        targetRunSlug: 'target-run',
      })).rejects.toThrow(/injected rename failure/);

      const targetPaths = buildRunPaths(cwd, 'target-run');
      expect(existsSync(targetPaths.reportsAbs)).toBe(false);
      expect(readResumeReportSnapshotManifest(cwd, 'target-run')).toBeUndefined();
      expectNoLeftovers('target-run');
      // source It’s constant.
      expect(readFileSync(join(buildRunPaths(cwd, 'source-run').reportsAbs, 'plan.md'), 'utf-8')).toBe('the plan');
    });

    it('does not touch the published pair even when the staging cleanup itself fails', async () => {
      seedSourceRun('source-a', { 'plan.md': 'plan from A' });
      seedSourceRun('source-b', { 'plan.md': 'plan from B' });
      const manifestA = await inheritResumeReportSnapshot({ cwd, sourceRunSlug: 'source-a', targetRunSlug: 'target-run' });
      const targetPaths = buildRunPaths(cwd, 'target-run');

      // B: Passing pre-check in the air) _ _ _ _ _ _
      // (Rm) is also the worst case that fails. I won't touch any released A pairs.
      fsControl.emptyReaddirOncePath = targetPaths.reportsAbs;
      fsControl.failRmForPrefix = join(targetPaths.runRootAbs, '.reports-inherit-tmp-');

      await expect(inheritResumeReportSnapshot({
        cwd,
        sourceRunSlug: 'source-b',
        targetRunSlug: 'target-run',
      })).rejects.toThrow();

      expect(fsControl.failedRmPaths).toHaveLength(1);
      const failedStagingPath = fsControl.failedRmPaths[0]!;
      expect(failedStagingPath.startsWith(join(targetPaths.runRootAbs, '.reports-inherit-tmp-'))).toBe(true);
      expect(existsSync(failedStagingPath)).toBe(true);
      expect(readFileSync(join(targetPaths.reportsAbs, 'plan.md'), 'utf-8')).toBe('plan from A');
      expect(readResumeReportSnapshotManifest(cwd, 'target-run')).toEqual(manifestA);
    });
  });

  // Codex competition itself: A of empty source and non-free source B are identical
  // We're not going to be able to do that. We're not going to be able to do that.
  // So, if you're going to use the word "perfect" as an example, then you're going to have one perfect pair of things.
  // So there is no window that can destroy a winner through an empty directory.
  it('keeps the published pair complete when an empty-source winner races a non-empty-source loser (codex scenario)', async () => {
    const sourceAPaths = buildRunPaths(cwd, 'source-empty');
    mkdirSync(sourceAPaths.reportsAbs, { recursive: true });
    writeFileSync(join(sourceAPaths.runRootAbs, 'meta.json'), '{}');
    seedSourceRun('source-full', { 'plan.md': 'plan from B' });

    // It's a perfect combination of manifest only.
    const manifestA = await inheritResumeReportSnapshot({ cwd, sourceRunSlug: 'source-empty', targetRunSlug: 'target-run' });
    const targetPaths = buildRunPaths(cwd, 'target-run');
    expect(readdirSync(targetPaths.reportsAbs)).toEqual([RESUME_ARTIFACTS_FILE_NAME]);

    // So let's look at some examples.
    // Since it is an empty directory containing manifest, rmdir/ rename will definitely withdraw.
    fsControl.emptyReaddirOncePath = targetPaths.reportsAbs;
    await expect(inheritResumeReportSnapshot({
      cwd,
      sourceRunSlug: 'source-full',
      targetRunSlug: 'target-run',
    })).rejects.toThrow();

    // The released pair remains the perfect pair of A.
    expect(readdirSync(targetPaths.reportsAbs)).toEqual([RESUME_ARTIFACTS_FILE_NAME]);
    expect(readResumeReportSnapshotManifest(cwd, 'target-run')).toEqual(manifestA);
    expectNoLeftovers('target-run');
  });

  // Codex Broker 4: Contemplating parallel register to same target.
  // We're going to have to make sure that we're on the winning side of the game.
  // It fails and does not break the winner's product and manifest.
  it('loses cleanly when a concurrent resume already published the same target after the pre-check', async () => {
    seedSourceRun('source-a', { 'plan.md': 'plan from A' });
    seedSourceRun('source-b', { 'plan.md': 'plan from B' });

    // Winner A will complete the release.
    const manifestA = await inheritResumeReportSnapshot({ cwd, sourceRunSlug: 'source-a', targetRunSlug: 'target-run' });
    const targetPaths = buildRunPaths(cwd, 'target-run');

    // Loser B: Starget was empty at pre-check
    // Resimulate the situation.isEmptyDir  readdirSync 1 Show only the time empty.
    fsControl.emptyReaddirOncePath = targetPaths.reportsAbs;
    await expect(inheritResumeReportSnapshot({
      cwd,
      sourceRunSlug: 'source-b',
      targetRunSlug: 'target-run',
    })).rejects.toThrow();

    // The winner A reports and manifests will not be overwritten or deleted in unscathed B.).
    expect(readFileSync(join(targetPaths.reportsAbs, 'plan.md'), 'utf-8')).toBe('plan from A');
    const manifest = readResumeReportSnapshotManifest(cwd, 'target-run');
    expect(manifest).toEqual(manifestA);
    expect(manifest?.sourceRunSlug).toBe('source-a');
    expectNoLeftovers('target-run');
  });
});
