/**
 * Unit tests for text display width utilities
 *
 * Tests full-width character detection, display width calculation,
 * ANSI stripping, and text truncation.
 */

import { describe, it, expect } from 'vitest';
import { createInterface } from 'node:readline';
import { PassThrough } from 'node:stream';
import {
  isFullWidth,
  getDisplayWidth,
  sanitizeTerminalText,
  sanitizeTerminalStreamText,
  truncateUtf8PreservingMarker,
  truncateText,
} from '../shared/utils/text.js';
import { MAX_AGENT_FAILURE_MESSAGE_BYTES } from '../shared/types/agent-failure.js';

function readlineWidth(text: string): number {
  const input = Object.assign(new PassThrough(), { isTTY: true });
  const output = Object.assign(new PassThrough(), { isTTY: true, columns: 1000 });
  const reader = createInterface({ input, output, terminal: true });
  reader.setPrompt('');
  reader.write(text);
  const { rows, cols } = reader.getCursorPos();
  reader.close();
  return rows * output.columns + cols;
}

describe('isFullWidth', () => {
  it('should return false for ASCII characters', () => {
    expect(isFullWidth('A'.codePointAt(0)!)).toBe(false);
    expect(isFullWidth('z'.codePointAt(0)!)).toBe(false);
    expect(isFullWidth('0'.codePointAt(0)!)).toBe(false);
    expect(isFullWidth(' '.codePointAt(0)!)).toBe(false);
  });

  it('should return true for double-width code points', () => {
    expect(isFullWidth('\u6f22'.codePointAt(0)!)).toBe(true);
    expect(isFullWidth('\u5b57'.codePointAt(0)!)).toBe(true);
  });

  it('should return true for double-width syllable blocks', () => {
    expect(isFullWidth('\ud55c'.codePointAt(0)!)).toBe(true);
  });

  it('should return true for fullwidth ASCII variants', () => {
    expect(isFullWidth('\uff21'.codePointAt(0)!)).toBe(true);
  });

  it('should return true for double-width letters in the U+1100 range', () => {
    // U+1100 (\u1100) is in double-width letters in the U+1100 range range
    expect(isFullWidth(0x1100)).toBe(true);
  });

  it('should return true for double-width radicals', () => {
    // U+2E80 is in double-width radicals range
    expect(isFullWidth(0x2E80)).toBe(true);
  });

  it('counts an emoji as two terminal columns', () => {
    expect(readlineWidth('😀')).toBe(2);
    expect(isFullWidth('😀'.codePointAt(0)!)).toBe(true);
  });
});

describe('getDisplayWidth', () => {
  it('should return 0 for empty string', () => {
    expect(getDisplayWidth('')).toBe(0);
  });

  it('should count ASCII characters as width 1', () => {
    expect(getDisplayWidth('hello')).toBe(5);
    expect(getDisplayWidth('abc123')).toBe(6);
  });

  it('should count double-width characters as width 2', () => {
    expect(getDisplayWidth('\u6f22\u5b57')).toBe(4);
    expect(getDisplayWidth('\u30c6\u30b9\u30c8')).toBe(6);
  });

  it('should handle mixed ASCII and double-width characters', () => {
    expect(getDisplayWidth('hello\u6f22\u5b57')).toBe(9); // 5 + 4
    expect(getDisplayWidth('AB\u6f22C')).toBe(5); // 1+1+2+1
  });

  it('matches Node readline for an emoji-containing failure header', () => {
    const header = `FAILURE_MARKER ${'😀'.repeat(60)}`;
    expect(readlineWidth(header)).toBe(135);
    expect(getDisplayWidth(header)).toBe(readlineWidth(header));
  });
});

describe('sanitizeTerminalText', () => {
  it('should visualize newline, carriage return, and tab characters', () => {
    expect(sanitizeTerminalText('line1\nline2\r\tend')).toBe('line1\\nline2\\r\\tend');
  });

  it('should visualize other control characters as hex escapes', () => {
    expect(sanitizeTerminalText(`start${String.fromCharCode(0x00)}${String.fromCharCode(0x1f)}${String.fromCharCode(0x7f)}end`))
      .toBe('start\\x00\\x1f\\x7fend');
  });

  it('should strip ANSI sequences before visualizing control characters', () => {
    expect(sanitizeTerminalText('\x1b[31mwarn\x1b[0m\n\x1b]0;title\x07\tok'))
      .toBe('warn\\n\\tok');
  });
});

describe('sanitizeTerminalStreamText', () => {
  it('preserves ordinary Unicode and stream whitespace while removing complete ANSI sequences', () => {
    expect(sanitizeTerminalStreamText('\u65e5\u672c\u8a9e safe 52;c;c2FmZQ==\n\r\t\x1b[31mnext\x1b[0m'))
      .toBe('\u65e5\u672c\u8a9e safe 52;c;c2FmZQ==\n\tnext');
    expect(sanitizeTerminalStreamText('safe \x1b]52;c;payload\x07next')).toBe('safe next');
  });

  it('visualizes C0, DEL, and C1 controls except preserved LF and TAB and removed CR', () => {
    const codes = [...Array.from({ length: 32 }, (_, index) => index), ...Array.from({ length: 33 }, (_, index) => index + 127)]
      .filter((code) => ![9, 10, 13].includes(code));
    for (const code of codes) {
      expect(sanitizeTerminalStreamText(String.fromCharCode(code))).toBe(`\\x${code.toString(16).padStart(2, '0')}`);
    }
  });

  it.each([
    { chunks: ['one\r\n\ttwo\n'], expected: 'one\n\ttwo\n' },
    { chunks: ['one\r', '\n\ttwo\n'], expected: 'one\n\ttwo\n' },
    { chunks: ['one\r', '\ttwo\n'], expected: 'one\ttwo\n' },
    { chunks: ['safe\rFORGED\n'], expected: 'safeFORGED\n' },
    { chunks: ['\r\rone\r\rtwo\r'], expected: 'onetwo' },
    { chunks: ['\r', '\r'], expected: '' },
  ])('removes every CR without changing LF and TAB in $chunks', ({ chunks, expected }) => {
    const output = chunks.map(sanitizeTerminalStreamText).join('');
    expect(output).not.toContain('\r');
    expect(output).toBe(expected);
  });

  it.each(['\x07', '\x1b\\'])('neutralizes OSC split at every boundary and one character at a time with terminator %j', (terminator) => {
    const input = `safe \x1b]52;c;c2FmZQ==${terminator}\nnext\n`;
    const partitions = Array.from({ length: input.length - 1 }, (_, index) => [input.slice(0, index + 1), input.slice(index + 1)]);
    partitions.push([...input]);
    for (const chunks of partitions) {
      const output = chunks.map(sanitizeTerminalStreamText).join('');
      expect(output).not.toMatch(/[\x1b\x07\x80-\x9f]/u);
      expect(output).toContain('safe');
      expect(output).toContain('\nnext\n');
    }
    expect(sanitizeTerminalStreamText('\x1b]')).toBe('\\x1b]');
    expect(sanitizeTerminalStreamText('ordinary\n')).toBe('ordinary\n');
  });
});

describe('truncateUtf8PreservingMarker', () => {
  it('should preserve an existing marker within the UTF-8 byte limit', () => {
    const marker = '[TRUNCATED: 12000 bytes, full text: .takt/runs/test/failures/provider-failure.txt]';
    const result = truncateUtf8PreservingMarker(
      `${'\u3042'.repeat(5000)}${marker}`,
      MAX_AGENT_FAILURE_MESSAGE_BYTES,
    );

    expect(Buffer.byteLength(result, 'utf8')).toBeLessThanOrEqual(MAX_AGENT_FAILURE_MESSAGE_BYTES);
    expect(result.endsWith(marker)).toBe(true);
  });

  it.each([
    [MAX_AGENT_FAILURE_MESSAGE_BYTES - 1, false],
    [MAX_AGENT_FAILURE_MESSAGE_BYTES, false],
    [MAX_AGENT_FAILURE_MESSAGE_BYTES + 1, true],
  ] as const)(
    'should handle an ASCII input of %i bytes at the truncation boundary',
    (byteLength, shouldTruncate) => {
      const input = 'x'.repeat(byteLength);
      const result = truncateUtf8PreservingMarker(input, MAX_AGENT_FAILURE_MESSAGE_BYTES);

      expect(Buffer.byteLength(result, 'utf8')).toBeLessThanOrEqual(MAX_AGENT_FAILURE_MESSAGE_BYTES);
      if (shouldTruncate) {
        expect(result).toMatch(/\[TRUNCATED: \d+ bytes\]$/);
      } else {
        expect(result).toBe(input);
      }
    },
  );

  it.each([
    [`${'\u754c'.repeat(2730)}a`, false],
    [`${'\u754c'.repeat(2730)}ab`, false],
    [`${'\u754c'.repeat(2730)}abc`, true],
  ] as const)('should preserve UTF-8 boundaries around the byte limit', (input, shouldTruncate) => {
    const result = truncateUtf8PreservingMarker(input, MAX_AGENT_FAILURE_MESSAGE_BYTES);

    expect(Buffer.byteLength(result, 'utf8')).toBeLessThanOrEqual(MAX_AGENT_FAILURE_MESSAGE_BYTES);
    expect(result).not.toContain('\uFFFD');
    if (shouldTruncate) {
      expect(result).toMatch(/\[TRUNCATED: \d+ bytes\]$/);
    } else {
      expect(result).toBe(input);
    }
  });
});

describe('truncateText', () => {
  it('should return empty string for non-positive maxWidth', () => {
    expect(truncateText('hello', 0)).toBe('');
    expect(truncateText('hello', -5)).toBe('');
  });

  it('should not truncate text shorter than maxWidth', () => {
    expect(truncateText('hello', 10)).toBe('hello');
  });

  it('should truncate and add ellipsis for long text', () => {
    const result = truncateText('hello world', 6);
    expect(result).toBe('hello…');
    expect(getDisplayWidth(result)).toBeLessThanOrEqual(6);
  });

  it('should handle double-width characters correctly when truncating', () => {
    // The five double-width characters require ten columns.
    const result = truncateText('\u6f22\u5b57\u30c6\u30b9\u30c8', 5);
    // Should fit within 5 columns including ellipsis
    expect(getDisplayWidth(result)).toBeLessThanOrEqual(5);
    expect(result.endsWith('…')).toBe(true);
  });

  it('should handle mixed content', () => {
    const result = truncateText('AB\u6f22\u5b57CD', 5);
    expect(getDisplayWidth(result)).toBeLessThanOrEqual(5);
    expect(result.endsWith('…')).toBe(true);
  });

  it('should truncate text at exact maxWidth since ellipsis space is reserved', () => {
    // truncateText always reserves 1 column for ellipsis
    expect(truncateText('abcde', 5)).toBe('abcd…');
  });

  it('should return text as-is when shorter than maxWidth', () => {
    expect(truncateText('abcd', 5)).toBe('abcd');
  });

  it('clips emoji without splitting a surrogate pair or exceeding terminal width', () => {
    const clipped = truncateText(`FAILURE_MARKER ${'😀'.repeat(60)}`, 30);
    expect(clipped).toContain('😀');
    expect(clipped).toMatch(/…$/u);
    expect(readlineWidth(clipped)).toBeLessThanOrEqual(30);
    expect(clipped).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/u);
  });

  it('omits a joined emoji sequence as a whole when it does not fit', () => {
    expect(truncateText('A👨‍👩‍👧‍👦B', 3)).toBe('A…');
  });
});
