/**
 * Interpretation of references and running time resolution.
 *
 * Previously reportDir because it was a simple string linkage (no existence check),
 * If you want to run this function, you can use the "regement" function to do the same thing.
 * We can't take over. We can't take over.
 * I was looking for a path, and I was searching for a path, v3-r4.
 * Check the file, usually ssymlink rejection.
 * I’ll replace it with a missing sentence.
 *
 * We're going to have to use this parser to make sure that we're not doing this.
 * I'm going to give you a static analysis and an interpreter for the execution.
 */

import { lstatSync, realpathSync, type Stats } from 'node:fs';
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import {
  classifyReportRelativePath,
  reportPathRejectionMessage,
} from '../../models/reserved-report-names.js';
import { readResumeReportSnapshotManifest } from '../run/resume-report-snapshot.js';
import { readRegularFileNoFollow } from '../../../shared/utils/private-file.js';
import { findReportInScopes } from './report-reference-scope.js';

export const REPORT_REFERENCE_PATTERN = /\{(report|report_history):([^}]+)\}/g;

export interface ExtractedReportReference {
  readonly kind: 'report' | 'report_history';
  readonly reference: string;
}

/** doctor static analysis of the current version and history. */
export function extractReportReferenceEntries(text: string | undefined): ExtractedReportReference[] {
  if (!text) {
    return [];
  }
  return [...text.matchAll(REPORT_REFERENCE_PATTERN)].flatMap((match) => {
    const kind = match[1];
    const reference = match[2];
    if ((kind !== 'report' && kind !== 'report_history') || reference === undefined || reference.length === 0) return [];
    return [{ kind, reference }];
  });
}

export function extractReportReferences(text: string | undefined): string[] {
  return extractReportReferenceEntries(text).filter(({ kind }) => kind === 'report').map(({ reference }) => reference);
}

export interface ResolveReportReferenceContext {
  /** Referenced step name (for error messages) */
  readonly stepName: string;
  /**
   * So we're going to have to make sure that we're not going to get into this problem.
   * not).workflow_call Child`reports/subworkflows/<segment>/`
   * As long as reportDir is named, read-only fallback to parent product
   * Used for solutions.
   */
  readonly reportsRootDir?: string;
  /** Regiment snapsshot solved by the original run coordinates. */
  readonly resumeReportConsumerKey?: string;
  /**
   * There are no epsilon previews for existence.
   * The context only). Contamination testing always works.
   */
  readonly validateExistence?: boolean;
  /** Observe the exact file selected after current, resume, and ancestor lookup. */
  readonly onResolvedPath?: (path: string) => void;
}

/**
 * Scope of solution results.`parent-run-readonly`  workflow_call Parents run
 * If you're looking at the results, you're going to write a sentence called '*read-only reference'.
 * (phase 2 / writeReportFile)Always with your namespace, not through this risolva
 * Parental reports are never written to report to reportDir.
 */
export type ResolvedReportReferenceScope =
  | 'step'
  | 'parent-run-readonly'
  | 'resume-snapshot-readonly'
  | 'missing';

export interface ResolvedReportReference {
  readonly content: string;
  readonly scope: ResolvedReportReferenceScope;
}

export interface ResolvedReportReferencePath {
  readonly path: string;
  readonly scope: Exclude<ResolvedReportReferenceScope, 'missing'>;
}

/** Sub-Workflow namespace directory name run-paths.ts versus structures. */
const SUBWORKFLOWS_NAMESPACE_DIR = 'subworkflows';

/** reportDir from absolute path run slug I’m going to draw it out. */
function deriveRunInfoFromReportDir(
  reportDir: string,
  reportsRootDir?: string,
): { cwd: string; runSlug: string; runsDirectory?: string } | undefined {
  if (reportsRootDir !== undefined) {
    const reportsRoot = resolve(reportsRootDir);
    const resolvedReportDir = resolve(reportDir);
    const fromReportsRoot = relative(reportsRoot, resolvedReportDir);
    if (fromReportsRoot === '..' || fromReportsRoot.startsWith(`..${sep}`) || isAbsolute(fromReportsRoot)) {
      return undefined;
    }
    const runRoot = dirname(reportsRoot);
    const runSlug = basename(runRoot);
    if (runSlug.length === 0) return undefined;
    return {
      cwd: resolvedReportDir,
      runSlug,
      runsDirectory: dirname(runRoot),
    };
  }
  const marker = `${sep}.takt${sep}runs${sep}`;
  const markerIndex = reportDir.lastIndexOf(marker);
  if (markerIndex < 0) {
    return undefined;
  }
  const cwd = reportDir.slice(0, markerIndex);
  const remainder = reportDir.slice(markerIndex + marker.length);
  const runSlug = remainder.split(sep)[0];
  if (!runSlug) {
    return undefined;
  }
  return { cwd, runSlug };
}

export function formatMissingReportReference(reference: string): string {
  return `(Report ${reference} does not exist for this run)`;
}

/** Treat missing path components as absent reports. */
function isMissingPathError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException).code;
  return code === 'ENOENT' || code === 'ENOTDIR';
}

function readPathValueOrUndefined<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch (error) {
    if (isMissingPathError(error)) {
      return undefined;
    }
    throw error;
  }
}

function readRegularReportFile(
  trustedRootDir: string,
  pathAbs: string,
  reference: string,
  stepName: string,
): { readonly path: string; readonly content: string } | undefined {
  const baseAbs = resolve(trustedRootDir);
  const relativeTarget = relative(baseAbs, pathAbs);
  const components = relativeTarget.split(sep).filter((component) => component.length > 0);
  let current = baseAbs;
  let targetStat: Stats | undefined;

  for (const component of ['', ...components]) {
    current = component.length > 0 ? resolve(current, component) : current;
    targetStat = readPathValueOrUndefined(() => lstatSync(current));
    if (targetStat === undefined) {
      return undefined;
    }
    if (targetStat.isSymbolicLink()) {
      throw new Error(
        `Report reference "${reference}" for step "${stepName}" resolves to a symlink at "${current}" or traverses a symlinked parent; refusing to follow it`,
      );
    }
  }

  const realBase = readPathValueOrUndefined(() => realpathSync(baseAbs));
  const realTarget = readPathValueOrUndefined(() => realpathSync(pathAbs));
  if (realBase === undefined || realTarget === undefined) {
    return undefined;
  }
  const realBasePrefix = realBase.endsWith(sep) ? realBase : realBase + sep;
  if (realTarget !== realBase && !realTarget.startsWith(realBasePrefix)) {
    throw new Error(
      `Report reference "${reference}" escapes the report directory for step "${stepName}" through its real path`,
    );
  }
  if (targetStat?.isFile() !== true) {
    throw new Error(
      `Report reference "${reference}" for step "${stepName}" is not a regular file: "${pathAbs}"`,
    );
  }
  const content = readPathValueOrUndefined(
    () => readRegularFileNoFollow(pathAbs, targetStat).toString('utf-8'),
  );
  return content === undefined ? undefined : { path: pathAbs, content };
}

function assertContained(reportDir: string, reference: string, stepName: string): string {
  const baseAbs = resolve(reportDir);
  const targetAbs = resolve(reportDir, reference);
  const basePrefix = baseAbs.endsWith(sep) ? baseAbs : baseAbs + sep;
  if (targetAbs !== baseAbs && !targetAbs.startsWith(basePrefix)) {
    throw new Error(
      `Report reference "${reference}" escapes the report directory for step "${stepName}"`,
    );
  }
  return targetAbs;
}

/** workflow_call Validate the namespace structure, and from the last parent reports root I will explain. */
function getParentWorkflowReportDirs(reportDir: string, reportsRootDir: string): string[] {
  const rootAbs = resolve(reportsRootDir);
  const dirAbs = resolve(reportDir);
  const components = relative(rootAbs, dirAbs)
    .split(sep)
    .filter((component) => component.length > 0);
  if (
    components.length < 2
    || components.length % 2 !== 0
    || components.some((component, index) => (
      index % 2 === 0 && component !== SUBWORKFLOWS_NAMESPACE_DIR
    ))
  ) {
    return [];
  }

  const parents: string[] = [];
  for (let length = components.length - 2; length >= 0; length -= 2) {
    parents.push(resolve(rootAbs, ...components.slice(0, length)));
  }
  return parents;
}

interface ExistingReportReferenceResolution extends ResolvedReportReferencePath {
  readonly content: string;
}

function resolveExistingReportReference(
  reportDir: string,
  normalizedReference: string,
  reference: string,
  targetAbs: string,
  context: ResolveReportReferenceContext,
): ExistingReportReferenceResolution | undefined {
  const reportsRoot = context.reportsRootDir;
  const trustedRoot = reportsRoot ?? reportDir;
  return findReportInScopes<ExistingReportReferenceResolution>(
    () => {
      const file = readRegularReportFile(trustedRoot, targetAbs, reference, context.stepName);
      return file === undefined ? undefined : { ...file, scope: 'step' };
    },
    () => {
      const runInfo = deriveRunInfoFromReportDir(reportDir, reportsRoot);
      if (runInfo === undefined || reportsRoot === undefined || context.resumeReportConsumerKey === undefined) {
        return undefined;
      }
      const manifest = readPathValueOrUndefined(
        () => readResumeReportSnapshotManifest(runInfo.cwd, runInfo.runSlug, runInfo.runsDirectory),
      );
      const snapshotReference = manifest?.resumeReportConsumers
        ?.find((consumer) => consumer.consumerKey === context.resumeReportConsumerKey)
        ?.references.find((entry) => entry.reference === normalizedReference);
      if (snapshotReference !== undefined) {
        const snapshotTargetAbs = assertContained(reportsRoot, snapshotReference.path, context.stepName);
        const snapshotFile = readRegularReportFile(
          reportsRoot,
          snapshotTargetAbs,
          reference,
          context.stepName,
        );
        if (snapshotFile !== undefined) {
          return { ...snapshotFile, scope: 'resume-snapshot-readonly' };
        }
      }
      return undefined;
    },
    reportsRoot === undefined ? [] : getParentWorkflowReportDirs(reportDir, reportsRoot).map((parentReportDir) => () => {
      const parentTargetAbs = assertContained(parentReportDir, normalizedReference, context.stepName);
      const parentFile = readRegularReportFile(
        reportsRoot,
        parentTargetAbs,
        reference,
        context.stepName,
      );
      return parentFile === undefined ? undefined : { ...parentFile, scope: 'parent-run-readonly' };
    }),
  );
}

/**
 * Resolve {report: X} to a real path.
 * Check (symlink rejection). Only files that aren't missing will be replaced with missing sentences.
 * `path` is the same as `${dir}/${reference}` Format (prompt body compatibility).
 *
 * The search order is the current workingflow name space, and resame snapsshot
 * The last parent to run is running ports route.
 * `context.reportsRootDir` Use only the structure-tested name space `scope`
 * `parent-run-readonly` — It’s not just a reference. It’s a read-only reference to the parent product
 * It's done for reportDir.
 */
export function resolveReportReferenceDetailed(
  reportDir: string,
  reference: string,
  context: ResolveReportReferenceContext,
): ResolvedReportReference {
  const classification = classifyReportRelativePath(reference);
  if (classification.kind !== 'public') {
    throw new Error(
      `Report reference for step "${context.stepName}" is invalid: ${reportPathRejectionMessage(reference)}`,
    );
  }
  const normalizedReference = classification.normalizedPath;
  const targetAbs = assertContained(reportDir, normalizedReference, context.stepName);
  if (context.validateExistence === false) {
    return { content: `${reportDir}/${normalizedReference}`, scope: 'step' };
  }
  const reportsRoot = context.reportsRootDir;
  const trustedRoot = reportsRoot ?? reportDir;
  assertContained(trustedRoot, relative(resolve(trustedRoot), resolve(reportDir)), context.stepName);
  const resolved = resolveExistingReportReference(
    reportDir,
    normalizedReference,
    reference,
    targetAbs,
    context,
  );
  if (resolved !== undefined) context.onResolvedPath?.(resolved.path);
  return resolved === undefined
    ? { content: formatMissingReportReference(normalizedReference), scope: 'missing' }
    : { content: resolved.content, scope: resolved.scope };
}

export function resolveReportReferencePath(
  reportDir: string,
  reference: string,
  context: ResolveReportReferenceContext,
): ResolvedReportReferencePath | undefined {
  const classification = classifyReportRelativePath(reference);
  if (classification.kind !== 'public') {
    throw new Error(
      `Report reference for step "${context.stepName}" is invalid: ${reportPathRejectionMessage(reference)}`,
    );
  }
  const normalizedReference = classification.normalizedPath;
  const targetAbs = assertContained(reportDir, normalizedReference, context.stepName);
  if (context.validateExistence === false) {
    return { path: targetAbs, scope: 'step' };
  }
  const reportsRoot = context.reportsRootDir;
  const trustedRoot = reportsRoot ?? reportDir;
  assertContained(trustedRoot, relative(resolve(trustedRoot), resolve(reportDir)), context.stepName);
  const resolved = resolveExistingReportReference(
    reportDir,
    normalizedReference,
    reference,
    targetAbs,
    context,
  );
  return resolved === undefined
    ? undefined
    : { path: resolved.path, scope: resolved.scope };
}

export function resolveReportReference(
  reportDir: string,
  reference: string,
  context: ResolveReportReferenceContext,
): string {
  return resolveReportReferenceDetailed(reportDir, reference, context).content;
}
