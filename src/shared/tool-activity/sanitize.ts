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
  // Match the text with the secret value in the same terminal expression and do not change the original secret value source.
  const normalized = [...known.values].map((value) => normalizeToolResultText(value));
  known.collect({ token: normalized });
  return known;
}

export function sanitizeToolResultText(text: string, source: unknown): string {
  return sanitizeNormalizedToolResultText(text, toolResultSensitiveValues(source));
}

/** Check with a secret value set in the same terminal expression as output. */
export function sanitizeNormalizedToolResultText(text: string, source: BoundedSensitiveValues): string {
  return sanitizeSensitiveTextWithKnownValues(normalizeToolResultText(text), source);
}
