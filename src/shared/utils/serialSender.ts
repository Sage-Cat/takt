export type SerialWrite<T> = (message: T, done: (error: Error | null) => void) => void;

interface PendingSend<T> {
  message: T;
  resolve(): void;
  reject(error: unknown): void;
}

/**
 * Serialize sends to one connection. Start each write after the previous callback completes.
 * Each caller waits for its own send to finish.
 */
export class SerialSender<T> {
  private readonly waiting: Array<PendingSend<T>> = [];
  private writing: PendingSend<T> | undefined;
  private closed: Error | undefined;

  constructor(private readonly write: SerialWrite<T>) {}

  send(message: T): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.closed !== undefined) { reject(this.closed); return; }
      this.waiting.push({ message, resolve, reject });
      if (this.writing === undefined) this.next();
    });
  }

  /** On disconnect or shutdown, release callers with active or queued writes. */
  close(error: Error): void {
    this.closed ??= error;
    const released = [...(this.writing === undefined ? [] : [this.writing]), ...this.waiting.splice(0)];
    this.writing = undefined;
    for (const pending of released) pending.reject(error);
  }

  private next(): void {
    const pending = this.waiting.shift();
    this.writing = pending;
    if (pending === undefined) return;
    // Ignore repeated write callbacks or callbacks received after close.
    const done = (error: unknown): void => {
      if (this.writing !== pending) return;
      if (error === null) pending.resolve();
      else pending.reject(error);
      this.next();
    };
    try { this.write(pending.message, done); }
    catch (error) { done(error); }
  }
}
