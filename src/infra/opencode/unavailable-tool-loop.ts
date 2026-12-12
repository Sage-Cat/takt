const UNAVAILABLE_TOOL_ERROR_PATTERNS = [
  'unavailable tool',
  'invalid tool',
];

const REPEATED_UNAVAILABLE_TOOL_THRESHOLD = 2;

function isUnavailableToolErrorMessage(message: string): boolean {
  const lower = message.toLowerCase();
  return UNAVAILABLE_TOOL_ERROR_PATTERNS.some((pattern) => lower.includes(pattern));
}

/**
 * A loop detection carries the tool name separately from the error message so
 * recovery can distinguish StructuredOutput from other tools directly.
 */
export interface UnavailableToolLoopDetection {
  readonly tool: string;
  readonly message: string;
}

export class UnavailableToolLoopDetector {
  private consecutiveUnavailableToolErrors = 0;
  private lastUnavailableToolCallId: string | undefined;

  observe(toolCallId: string, tool: string, message: string): UnavailableToolLoopDetection | undefined {
    if (!isUnavailableToolErrorMessage(message)) {
      this.reset();
      return undefined;
    }

    if (toolCallId === this.lastUnavailableToolCallId) {
      return undefined;
    }

    this.lastUnavailableToolCallId = toolCallId;
    this.consecutiveUnavailableToolErrors += 1;

    if (this.consecutiveUnavailableToolErrors < REPEATED_UNAVAILABLE_TOOL_THRESHOLD) {
      return undefined;
    }

    return {
      tool,
      message: `OpenCode unavailable tool loop detected for tool "${tool}": ${message}`,
    };
  }

  reset(): void {
    this.consecutiveUnavailableToolErrors = 0;
    this.lastUnavailableToolCallId = undefined;
  }
}

const INVALID_ARGUMENT_ERROR_PATTERNS = [
  'invalid arguments',
  'schemaerror',
  // OpenCode reports missing required arguments before schema validation.
  // One observed run called read 219 times in a row without filePath.
  'is missing or invalid',
];

// Allow more invalid-argument retries because ordinary trial and error can produce this response.
const REPEATED_INVALID_ARGUMENT_THRESHOLD = 4;

function isInvalidArgumentErrorMessage(message: string): boolean {
  const lower = message.toLowerCase();
  return INVALID_ARGUMENT_ERROR_PATTERNS.some((pattern) => lower.includes(pattern));
}

/**
 * Stop repeated argument validation errors from calls to the same available tool.
 * A model was observed repeating such a call for more than ten minutes.
 */
export class InvalidToolArgumentLoopDetector {
  private consecutiveInvalidArgumentErrors = 0;
  private lastToolName: string | undefined;
  private lastCallId: string | undefined;

  observe(toolCallId: string, tool: string, message: string): string | undefined {
    if (!isInvalidArgumentErrorMessage(message)) {
      this.reset();
      return undefined;
    }

    if (toolCallId === this.lastCallId) {
      return undefined;
    }
    this.lastCallId = toolCallId;

    if (tool !== this.lastToolName) {
      this.lastToolName = tool;
      this.consecutiveInvalidArgumentErrors = 1;
      return undefined;
    }

    this.consecutiveInvalidArgumentErrors += 1;
    if (this.consecutiveInvalidArgumentErrors < REPEATED_INVALID_ARGUMENT_THRESHOLD) {
      return undefined;
    }

    return `OpenCode invalid tool argument loop detected for tool "${tool}": ${message}`;
  }

  reset(): void {
    this.consecutiveInvalidArgumentErrors = 0;
    this.lastToolName = undefined;
    this.lastCallId = undefined;
  }
}

// The progress-aware burst guard and hard cost limit replaced the old cumulative
// error cap of 25, which could interrupt a productive run with repeated successes.
