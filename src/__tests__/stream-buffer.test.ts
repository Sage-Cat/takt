import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LineTimeSliceBuffer } from '../core/workflow/engine/stream-buffer.js';

describe('LineTimeSliceBuffer', () => {
  beforeEach(() => {
    vi.useRealTimers();
  });

  it('Return to the new line and the rest buffer', () => {
    const flushed: Array<{ key: string; text: string }> = [];
    const buffer = new LineTimeSliceBuffer({
      flushIntervalMs: 100,
      onTimedFlush: (key, text) => flushed.push({ key, text }),
    });

    const lines = buffer.push('a', 'hello\nworld');
    expect(lines).toEqual(['hello']);
    expect(flushed).toEqual([]);
  });

  it('Flash unrelined buffer after time-slice', async () => {
    vi.useFakeTimers();
    const flushed: Array<{ key: string; text: string }> = [];
    const buffer = new LineTimeSliceBuffer({
      flushIntervalMs: 50,
      minTimedFlushChars: 1,
      onTimedFlush: (key, text) => flushed.push({ key, text }),
    });

    buffer.push('a', 'partial');
    expect(flushed).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(60);
    expect(flushed).toEqual([{ key: 'a', text: 'partial' }]);
  });

  it('Time-sliceflush will be cut to border space/ Punctuation', async () => {
    vi.useFakeTimers();
    const flushed: Array<{ key: string; text: string }> = [];
    const buffer = new LineTimeSliceBuffer({
      flushIntervalMs: 50,
      minTimedFlushChars: 10,
      onTimedFlush: (key, text) => flushed.push({ key, text }),
    });

    buffer.push('a', 'hello world from buffer');
    await vi.advanceTimersByTimeAsync(60);

    expect(flushed).toHaveLength(1);
    expect(flushed[0]).toEqual({ key: 'a', text: 'hello world from ' });
    expect(buffer.flushAll()).toEqual([{ key: 'a', text: 'buffer' }]);
  });

  it.each([1, 10, 24, 30])(
    'The first boundary character is not cut,minTimedFlushChars=%s But not split the same',
    async (minTimedFlushChars) => {
      vi.useFakeTimers();
      const flushed: Array<{ key: string; text: string }> = [];
      const buffer = new LineTimeSliceBuffer({
        flushIntervalMs: 50,
        minTimedFlushChars,
        maxTimedBufferMs: 120,
        onTimedFlush: (key, text) => flushed.push({ key, text }),
      });

      buffer.push('a', ' ag');
      await vi.advanceTimersByTimeAsync(50);
      expect(flushed).toHaveLength(0);

      buffer.push('a', 'ent');
      await vi.advanceTimersByTimeAsync(100);

      expect(flushed).toHaveLength(1);
      expect(flushed[0]).toEqual({ key: 'a', text: ' agent' });
      expect(buffer.flushAll()).toEqual([]);
    },
  );

  it('Without boundaries, strings will be forced to flash after maxTimedBufferMs', async () => {
    vi.useFakeTimers();
    const flushed: Array<{ key: string; text: string }> = [];
    const buffer = new LineTimeSliceBuffer({
      flushIntervalMs: 50,
      minTimedFlushChars: 100,
      maxTimedBufferMs: 120,
      onTimedFlush: (key, text) => flushed.push({ key, text }),
    });

    buffer.push('a', 'Takamatsu City Childcare Demand');
    await vi.advanceTimersByTimeAsync(60);
    expect(flushed).toEqual([]);

    await vi.advanceTimersByTimeAsync(120);
    expect(flushed).toEqual([{ key: 'a', text: 'Takamatsu City Childcare Demand' }]);
  });

  it('Stop the timer at the flashAll and retrieve the contents', () => {
    const flushed: Array<{ key: string; text: string }> = [];
    const buffer = new LineTimeSliceBuffer({
      flushIntervalMs: 100,
      onTimedFlush: (key, text) => flushed.push({ key, text }),
    });

    buffer.push('a', 'x');
    buffer.push('b', 'y');

    expect(buffer.flushAll()).toEqual([
      { key: 'a', text: 'x' },
      { key: 'b', text: 'y' },
    ]);
    expect(flushed).toEqual([]);
  });
});
