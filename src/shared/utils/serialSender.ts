export type SerialWrite<T> = (message: T, done: (error: Error | null) => void) => void;

interface PendingSend<T> {
  message: T;
  resolve(): void;
  reject(error: unknown): void;
}

/**
 * Composes sending to one connection. Wait for callback to complete the previous writing and then write the next.
 * The call is to wait until it's finished sending itself.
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

  /** Free the sender while writing and waiting at the time of cutting and closing. */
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
    // After closing and second notice of completion, you won't start writing next.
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
