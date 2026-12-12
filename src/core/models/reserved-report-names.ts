/**
 * Reports/ Reservation filenames below.
 *
 * This is the title of the title of the project.
 * It's an internal file that's placed inside, and it can collide with the product namespace of Workflow.
 * Zedu test-report-writer on the full border output agreement.
 * And I said, "Well, I'm not going to do that," and I said, "I'm going to do that."
 * Avoid an accident that "unintendedly dependent on internal formats" means that the results will disappear quietly with unconditioned exception.
 */

import { findUnicode17UnassignedCodePoint } from '../../shared/utils/unicode-17-assigned-repertoire.js';
import { unicodeDefaultCaseFoldNfc } from '../../shared/utils/unicode-default-case-fold.js';

export const RESUME_ARTIFACTS_FILE_NAME = 'resume-artifacts.json';
export const RESUME_REPORT_STAGING_PREFIX = '.reports-inherit-tmp-';
export const REPORT_INTERNAL_NAMESPACE = '.takt-report-internal';
export const REPORT_EXECUTIONS_DIRECTORY = `${REPORT_INTERNAL_NAMESPACE}/executions`;

export type ReportRelativePathClassification =
  | {
    readonly kind: 'public';
    readonly normalizedPath: string;
    readonly portableIdentity: string;
  }
  | {
    readonly kind: 'reserved-manifest';
    readonly normalizedPath: string;
    readonly portableIdentity: string;
  }
  | {
    readonly kind: 'internal-namespace';
    readonly normalizedPath: string;
    readonly portableIdentity: string;
  }
  | { readonly kind: 'invalid'; readonly normalizedPath: string; readonly reason: string };

/**
 * Useable path categories, usually on all borders of report.
 * The input is trim/ localize, and doesn't rewrite it to another name, and reject noncanonical expressions.
 */
export function classifyReportRelativePath(path: string): ReportRelativePathClassification {
  if (!path.isWellFormed()) {
    return { kind: 'invalid', normalizedPath: path, reason: 'must be well-formed UTF-16' };
  }
  const unassignedCodePoint = findUnicode17UnassignedCodePoint(path);
  if (unassignedCodePoint !== undefined) {
    return {
      kind: 'invalid',
      normalizedPath: path,
      reason: `U+${unassignedCodePoint.toString(16).toUpperCase()} is outside the Unicode 17 assigned repertoire`,
    };
  }
  if (path.length === 0 || path.includes('\0')) {
    return { kind: 'invalid', normalizedPath: path, reason: 'empty or NUL-containing path' };
  }
  if (path !== path.trim()) {
    return { kind: 'invalid', normalizedPath: path, reason: 'leading or trailing whitespace' };
  }
  if (path.includes('\\')) {
    return { kind: 'invalid', normalizedPath: path, reason: 'non-canonical path separator' };
  }
  if (path.startsWith('/') || /^[A-Za-z]:/.test(path)) {
    return { kind: 'invalid', normalizedPath: path, reason: 'absolute path' };
  }
  const segments = path.split('/');
  if (segments.some((segment) => segment.length === 0)) {
    return { kind: 'invalid', normalizedPath: path, reason: 'empty path segment' };
  }
  if (segments.some((segment) => segment === '.' || segment === '..')) {
    return { kind: 'invalid', normalizedPath: path, reason: 'dot path segment' };
  }
  const portableIdentity = unicodeDefaultCaseFoldNfc(path);
  const identitySegments = portableIdentity.split('/');
  const firstSegment = identitySegments[0]!;
  const baseName = identitySegments[identitySegments.length - 1]!;
  if (firstSegment === REPORT_INTERNAL_NAMESPACE) {
    return { kind: 'internal-namespace', normalizedPath: path, portableIdentity };
  }
  if (baseName === RESUME_ARTIFACTS_FILE_NAME) {
    return { kind: 'reserved-manifest', normalizedPath: path, portableIdentity };
  }
  return { kind: 'public', normalizedPath: path, portableIdentity };
}

/** Common error messages for refusal of reservation names (use the main word for each boundary). */
function reservedReportFileNameMessage(name: string): string {
  return `"${name}" is a reserved internal file name reserved for the internal resume snapshot manifest (${RESUME_ARTIFACTS_FILE_NAME}); choose a different report name`;
}

export function reportPathRejectionMessage(name: string): string {
  const classification = classifyReportRelativePath(name);
  switch (classification.kind) {
    case 'public':
      throw new Error(`Report path "${name}" is public and has no rejection message`);
    case 'reserved-manifest':
      return reservedReportFileNameMessage(name);
    case 'internal-namespace':
      return `"${name}" uses the internal report namespace "${REPORT_INTERNAL_NAMESPACE}"`;
    case 'invalid':
      return `"${name}" is not a valid report-relative path: ${classification.reason}`;
  }
}
