import { createSensitiveTextStreamRedactor } from '../utils/sensitiveText.js';
import type { ToolActivityResultView } from './presentation.js';
import { classifyToolResult } from './result.js';
import { normalizeToolResultText, toolResultSensitiveValues } from './sanitize.js';
import type { ToolActivityEntry } from './types.js';

/** For raw TUI output only. The daemon already redacts its output. */
export class RunningToolResult {
  private readonly redactor = createSensitiveTextStreamRedactor();
  private consumed = 0;
  private text = '';

  read(entry: ToolActivityEntry): void {
    const source = toolResultSensitiveValues(entry.input);
    this.redactor.sensitiveValues.collect(source);
    const result = classifyToolResult(entry.output);
    // As in main, hold any secrets identified by JSON keys until the result is complete.
    if (result.kind !== 'text') return;
    const normalized = normalizeToolResultText(result.text);
    this.text += this.redactor.write(normalized.slice(this.consumed), source);
    this.consumed = normalized.length;
  }

  /** Render the unconfirmed tail as a redacted preview while awaiting completion. */
  preview(entry: ToolActivityEntry): ToolActivityResultView {
    return { text: this.text + this.redactor.preview(toolResultSensitiveValues(entry.input)), sensitiveValues: this.redactor.sensitiveValues };
  }
}
