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
 * The result of the unavailableToolToopDector fire.
 *
 * We're going to return the error string. We're going to return the error string.
 * I'm going to guess which tool I fired with with.
 * I'm going to show you how to do this.
 * I'll try to do it without regular expressions.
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
  // OpenCode plays the required missing arguments before the skima test.
  // (Information by this sentence: qwen called read 219 consecutive times without filePath.)
  'is missing or invalid',
];

// The error argument may also occur in normal trial and error, so it will relax the threshold than unavailable.
const REPEATED_INVALID_ARGUMENT_THRESHOLD = 4;

function isInvalidArgumentErrorMessage(message: string): boolean {
  const lower = message.toLowerCase();
  return INVALID_ARGUMENT_ERROR_PATTERNS.some((pattern) => lower.includes(pattern));
}

/**
 * The detector for the loop that keeps calling real tools with broken arguments.
 * UnavailableToolToopDector brother:
 * This will cut off "a series of error arguments to the same tool."
 * In fact, a weak model has been running for more than ten minutes in this state.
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

// We're going to go through all of the errors that we've seen before.
// Tool-Gardd.ts progress detection found plus absolute cost limit
// V3-r4 reality: killing runn by miscategorizing a successful productive run as an empty run.
