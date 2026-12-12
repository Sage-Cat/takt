import {
  createBoundedSensitiveValues,
  sanitizeSensitiveTextWithKnownValues,
  type BoundedSensitiveValues,
} from '../utils/sensitiveText.js';
import { sanitizeTerminalStreamText } from '../utils/text.js';
import { stableToolResultPrefix } from './result.js';

export function normalizeToolResultText(text: string): string {
  return sanitizeTerminalStreamText(stableToolResultPrefix(text));
}

export function toolResultSensitiveValues(source: unknown): ReturnType<typeof createBoundedSensitiveValues> {
  const known = createBoundedSensitiveValues();
  known.collect(source);
  // Match the content and secrets in the same terminal representation. Preserve the original secret values.
  const normalized = [...known.values].map((value) => normalizeToolResultText(value));
  known.collect({ token: normalized });
  return known;
}

export function sanitizeToolResultText(text: string, source: unknown): string {
  return sanitizeNormalizedToolResultText(text, toolResultSensitiveValues(source));
}

/** Normalize the secret values to match the terminal representation of the output. */
export function sanitizeNormalizedToolResultText(text: string, source: BoundedSensitiveValues): string {
  return sanitizeSensitiveTextWithKnownValues(normalizeToolResultText(text), source);
}
