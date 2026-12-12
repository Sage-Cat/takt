import { createSensitiveTextStreamRedactor } from '../utils/sensitiveText.js';
import type { ToolActivityResultView } from './presentation.js';
import { classifyToolResult } from './result.js';
import { normalizeToolResultText, toolResultSensitiveValues } from './sanitize.js';
import type { ToolActivityEntry } from './types.js';

/** Normal TUI Use only raw output.daemon does not apply to masked output. */
export class RunningToolResult {
  private readonly redactor = createSensitiveTextStreamRedactor();
  private consumed = 0;
  private text = '';

  read(entry: ToolActivityEntry): void {
    const source = toolResultSensitiveValues(entry.input);
    this.redactor.sensitiveValues.collect(source);
    const result = classifyToolResult(entry.output);
    // The secret value we will later identify from JSON's item name will not be released before completion.)
    if (result.kind !== 'text') return;
    const normalized = normalizeToolResultText(result.text);
    this.text += this.redactor.write(normalized.slice(this.consumed), source);
    this.consumed = normalized.length;
  }

  /** The end of the masked mask is not confirmed only by adding the masked temporary display. */
  preview(entry: ToolActivityEntry): ToolActivityResultView {
    return { text: this.text + this.redactor.preview(toolResultSensitiveValues(entry.input)), sensitiveValues: this.redactor.sensitiveValues };
  }
}
