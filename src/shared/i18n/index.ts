/**
 * UI label loader utility
 *
 * Loads the English UI labels and provides
 * key-based access with template variable substitution.
 *
 * This module handles UI labels only — AI prompts live in ../prompts/.
 */

import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import type { Language } from '../../core/models/types.js';
import { DEFAULT_LANGUAGE } from '../constants.js';

const labelsPath = join(dirname(fileURLToPath(import.meta.url)), 'labels_en.yaml');
const labels = parseYaml(await readFile(labelsPath, 'utf8')) as Record<string, unknown>;

/**
 * Resolve a dot-separated key path to a value in a nested object.
 * Returns undefined if the path does not exist.
 */
function resolveKey(obj: Record<string, unknown>, keyPath: string): unknown {
  const parts = keyPath.split('.');
  let current: unknown = obj;
  for (const part of parts) {
    if (current === null || current === undefined || typeof current !== 'object') {
      return undefined;
    }
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

/**
 * Replace {key} placeholders in a template string with values from vars.
 * Unmatched placeholders are left as-is.
 */
function applyVars(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    if (key in vars) {
      const value: string = vars[key] as string;
      return value;
    }
    return match;
  });
}

/**
 * Get a UI label string by dot-separated key.
 *
 * Template variables in `{name}` format are replaced when `vars` is given.
 */
export function getLabel(
  key: string,
  lang?: Language,
  vars?: Record<string, string>,
): string {
  const value = resolveKey(labels, key);
  if (typeof value !== 'string') {
    throw new Error(`Label key not found: ${key}${lang ? ` (lang: ${DEFAULT_LANGUAGE})` : ''}`);
  }

  if (vars) {
    return applyVars(value, vars);
  }
  return value;
}

/**
 * Get a nested object by dot-separated key.
 *
 * Useful for structured label groups (e.g. UI text objects).
 */
export function getLabelObject<T>(key: string, lang?: Language): T {
  const value = resolveKey(labels, key);
  if (value === undefined || value === null) {
    throw new Error(`Label key not found: ${key}${lang ? ` (lang: ${DEFAULT_LANGUAGE})` : ''}`);
  }

  return value as T;
}
