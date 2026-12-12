/**
 * Markdown template loader
 *
 * Loads prompt strings from Markdown template files (.md),
 * applies {{variable}} substitution and {{#if}}...{{else}}...{{/if}}
 * conditional blocks.
 *
 * Template engine functions (processConditionals, substituteVariables,
 * renderTemplate) are delegated to faceted-prompting.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Language } from '../../core/models/types.js';
import { renderTemplate } from '#faceted-prompting';
import { expandFacetIncludes } from '#faceted-prompting/cli/facet-includes';
import { DEFAULT_LANGUAGE } from '../constants.js';

export { renderTemplate } from '#faceted-prompting';

/** Cached raw template text (before variable substitution) */
const templateCache = new Map<string, string>();

/**
 * Resolve template file path.
 *
 * Loads the English template by name.
 * Throws if the file does not exist.
 */
function resolveTemplatePath(name: string): string {
  const __dirname = dirname(fileURLToPath(import.meta.url));

  const templatePath = join(__dirname, DEFAULT_LANGUAGE, `${name}.md`);
  if (existsSync(templatePath)) {
    return templatePath;
  }

  throw new Error(
    `Template not found: ${name} (lang: ${DEFAULT_LANGUAGE})`,
  );
}

/**
 * Strip HTML meta comments (<!-- ... -->) from template content.
 */
function stripMetaComments(content: string): string {
  return content
    .replace(/^<!-- markdownlint-disable MD041 -->\r?\n/, '')
    .replace(/<!--[\s\S]*?-->/g, '');
}

/**
 * Read raw template text with caching.
 */
function readTemplate(filePath: string): string {
  const cached = templateCache.get(filePath);
  if (cached !== undefined) return cached;

  const raw = readFileSync(filePath, 'utf-8');
  const content = stripMetaComments(raw);
  templateCache.set(filePath, content);
  return content;
}

/**
 * Load a Markdown template, apply variable substitution and conditional blocks.
 *
 * @param name  Template name (without extension), e.g. 'score_interactive_system_prompt'
 * @param _lang  Language argument retained for existing callers.
 * @param vars  Variable values to substitute
 * @returns Final prompt string
 */
export function loadTemplate(
  name: string,
  _lang: Language,
  vars?: Record<string, string | boolean | null>,
): string {
  const filePath = resolveTemplatePath(name);
  const facetsRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'builtins', DEFAULT_LANGUAGE, 'facets');
  const { body: raw } = expandFacetIncludes({
    body: readTemplate(filePath),
    facetsRoots: [facetsRoot], repertoireDirs: [], allowedRoots: [facetsRoot],
  });

  if (vars) {
    const templateVars: Record<string, string | boolean> = {};
    for (const [key, value] of Object.entries(vars)) {
      if (value !== null) {
        templateVars[key] = value;
      }
    }
    return renderTemplate(raw, templateVars);
  }
  return raw;
}

/** Reset cache (for tests) */
export function _resetCache(): void {
  templateCache.clear();
}

/**
 * Wrap an instruction with the JSON-schema-in-prompt fallback contract
 * (fenced JSON block matching the given schema).
 *
 * Shared by StepExecutor.buildPhase1Instruction (providers without native
 * structured-output support) and the OpenCode client's post-degradation
 * calls (src/infra/opencode/attempt-runner.ts), so the two call
 * sites can never drift on the wrapping contract.
 */
export function buildStructuredJsonSchemaInstruction(
  instruction: string,
  schema: Record<string, unknown>,
  lang: Language = DEFAULT_LANGUAGE,
): string {
  return loadTemplate('parts/structured_json_schema_instruction', lang, {
    instruction,
    schemaJson: JSON.stringify(schema, null, 2),
  });
}
