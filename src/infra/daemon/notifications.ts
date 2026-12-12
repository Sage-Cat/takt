import { createHash } from 'node:crypto';
import type { BigIntStats } from 'node:fs';
import { lstat, opendir, stat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod/v4';
import { FileAsyncLock } from './lock.js';
import { ensurePrivateDirectory, hasCode, readEntirePrivateFile, writePrivateFile } from './privateFile.js';
import { ProposalsSchema } from '../conversations/schema.js';

const managerId = z.string().regex(/^manager-[a-f0-9]{64}$/);
export const DirectorNotificationTargetSchema = z.union([
  z.object({ managerId, cwd: z.string().refine(isAbsolute), goalId: z.uuid(), inquiryId: z.uuid().optional() }).strict(),
  z.object({ managerId, inquiryId: z.uuid() }).strict(),
]);
export const DirectorNotificationSubjectSchema = z.object({
  key: z.string().min(1), state: z.string().min(1), target: DirectorNotificationTargetSchema.optional(),
}).strict();

const notification = z.object({ id: z.string().min(1).max(128), message: z.string().min(1), turnOperationId: z.string().min(1).optional(),
  conversationId: z.string().min(1).optional(),
  proposalEvent: z.object({ proposals: ProposalsSchema }).strict().optional(),
  subject: DirectorNotificationSubjectSchema.optional() }).strict();
const storedNotification = notification.extend({ clearOperationId: z.string().min(1).nullable().optional() });
export type DirectorNotification = Pick<z.infer<typeof notification>, 'id' | 'message' | 'proposalEvent'>;
export type DirectorNotificationSubject = NonNullable<z.infer<typeof notification>['subject']>;
type Notification = z.infer<typeof notification>;
interface StoredNotice {
  value: Notification;
  recordedAt: string;
  savedAtNanoseconds: bigint;
}
interface NoticeMetadata {
  identity: string;
  recordedAt: string;
  savedAtNanoseconds: bigint;
}
const key = (value: string): string => createHash('sha256').update(value).digest('hex');
const MANAGER_RESULT_PREFIX = 'result-';
export const managerResultNotificationId = (operationId: string): string => `${MANAGER_RESULT_PREFIX}${operationId}`;
export function managerResultOperationId(notificationId: string): string | undefined {
  return notificationId.startsWith(MANAGER_RESULT_PREFIX) ? notificationId.slice(MANAGER_RESULT_PREFIX.length) : undefined;
}
/** The maximum limit of the total size of the notification to be held on this website. It does not hold the excess amount, so please read it every time you scan. */
const MAX_CACHED_NOTIFICATION_BYTES = 16 * 1024 * 1024;
const fileIdentity = (info: BigIntStats): string =>
  `${info.dev}:${info.ino}:${info.mtimeNs}:${info.ctimeNs}:${info.size}`;

export class ManagerResultNotificationConflictError extends Error {
  constructor(notificationId: string) {
    super(`A different notification is already saved as ${notificationId}`);
  }
}

export class DaemonNotifications {
  private readonly directory: string;
  private readonly lock = new FileAsyncLock();
  /** directory stamp Use read notifications to rotate while not changing. */
  private readonly index: { stamp: string | undefined; directoryId: string | undefined; values: Map<string, StoredNotice & { bytes: number; identity: string }>; cachedBytes: number; complete: boolean } = { stamp: undefined, directoryId: undefined, values: new Map(), cachedBytes: 0, complete: false };
  /** A waiting matrix for the execution of the index, so that each one of the scans does not rewrite the index at the same time. */
  private pending = Promise.resolve();
  /** save() will proceed each time you write. After the start of the scan, the scan will stamp Don’t give up. */
  private generation = 0;
  constructor(directory: string) {
    this.directory = join(directory, 'director-notifications');
  }

  async save(input: z.infer<typeof notification>, signal: AbortSignal, duplicate?: 'match_content'): Promise<boolean> {
    const value = notification.parse(input);
    return this.lock.exclusive(join(this.directory, '.lock'), async () => {
      signal.throwIfAborted();
      const name = `${key(value.id)}.json`;
      const path = join(this.directory, name);
      const serialized = JSON.stringify(value);
      const previous = await this.readNotice(value.id);
      if (previous !== undefined) {
        if (JSON.stringify(previous.value) === serialized) return false;
        if (duplicate === 'match_content') {
          if (previous.value.message === value.message
            && isDeepStrictEqual(previous.value.subject?.target, value.subject?.target)) return false;
          throw new ManagerResultNotificationConflictError(value.id);
        }
        throw new Error('Notification ID reused with different content');
      }
      if (value.subject !== undefined) {
        for await (const saved of this.storedNotifications()) {
          if (saved.subject?.key === value.subject.key && saved.subject.state === value.subject.state) return false;
        }
      }
      await writePrivateFile(path, serialized, signal);
      this.generation += 1;
      this.index.stamp = undefined;
      const info = await this.metadata(path);
      if (info !== undefined) this.retain(name, value, Buffer.byteLength(serialized), info);
      return true;
    }, { signal, timeoutMs: 5000 });
  }

  async *iterate(): AsyncGenerator<Notification> {
    for await (const { value } of this.refresh()) yield structuredClone(value);
  }

  async *iterateHistory(): AsyncGenerator<Notification & { recordedAt: string; savedAtNanoseconds: bigint }> {
    for await (const { value, recordedAt, savedAtNanoseconds } of this.refresh()) {
      yield { ...structuredClone(value), recordedAt, savedAtNanoseconds };
    }
  }

  async read(id: string): Promise<(Notification & { recordedAt: string }) | undefined> {
    const saved = await this.readNotice(id);
    return saved === undefined ? undefined : { ...saved.value, recordedAt: saved.recordedAt };
  }

  private async readNotice(id: string): Promise<StoredNotice | undefined> {
    const uuid = z.uuid().safeParse(id);
    const names = [`${key(id)}.json`, ...(uuid.success ? [`${uuid.data}.json`] : [])];
    for (const name of names) {
      const path = join(this.directory, name);
      const info = await this.metadata(path);
      if (info === undefined) continue;
      const content = await readEntirePrivateFile(path);
      if (content === undefined) throw new Error('Notification disappeared during read');
      const value = this.parseNotice(content);
      if (value.id !== id) throw new Error('Notification identity mismatch');
      return { value, recordedAt: info.recordedAt, savedAtNanoseconds: info.savedAtNanoseconds };
    }
    return undefined;
  }

  private parseNotice(content: Buffer): Notification {
    const value = storedNotification.parse(JSON.parse(content.toString('utf8')) as unknown);
    delete value.clearOperationId;
    return value;
  }

  /** Read the saved notifications directly from the directory, without the hash and queue.save() for duplicate confirmation only. */
  private async *storedNotifications(): AsyncGenerator<Notification> {
    await ensurePrivateDirectory(this.directory);
    for await (const entry of await opendir(this.directory)) {
      if (!entry.name.endsWith('.json')) continue;
      const content = await readEntirePrivateFile(join(this.directory, entry.name));
      if (content === undefined) throw new Error('Notification disappeared during read');
      const value = this.parseNotice(content);
      if (entry.name !== `${key(value.id)}.json` && entry.name !== `${z.uuid().parse(value.id)}.json`) throw new Error('Notification identity mismatch');
      yield value;
    }
  }

  private refresh(): AsyncGenerator<StoredNotice> {
    const previous = this.pending;
    let release!: () => void;
    this.pending = new Promise<void>((resolve) => { release = resolve; });
    return this.serializedScan(previous, release);
  }

  private async *serializedScan(previous: Promise<void>, release: () => void): AsyncGenerator<StoredNotice> {
    await previous;
    try {
      yield* this.scan();
    } finally {
      release();
    }
  }

  private async *scan(): AsyncGenerator<StoredNotice> {
    const generation = this.generation;
    await ensurePrivateDirectory(this.directory);
    const info = await stat(this.directory);
    const stamp = JSON.stringify([info.dev, info.ino, info.mtimeMs]);
    if (stamp === this.index.stamp && this.index.complete) {
      // The stored notifications are returned in the same file name order as the scan.
      // If saving doesn't break the index on the way back, we'll make sure the value itself is determined.
      const entries = [...this.index.values.entries()].sort(([left], [right]) => left.localeCompare(right));
      for (const [, entry] of entries) yield entry;
      return;
    }
    const directoryId = JSON.stringify([info.dev, info.ino, info.birthtimeMs]);
    if (directoryId !== this.index.directoryId) {
      // When the directory is re-created, files with the same name will be different, so you can't use read notifications.
      // The identifier also includes creation time.
      this.index.values.clear();
      this.index.cachedBytes = 0;
      this.index.directoryId = directoryId;
    }
    const names: string[] = [];
    for await (const entry of await opendir(this.directory)) {
      if (entry.name.endsWith('.json')) names.push(entry.name);
    }
    // Reading in order of filenames does not affect the sequence of columns and index inserts.
    names.sort((left, right) => left.localeCompare(right));
    let complete = true;
    for (const name of names) {
      const path = join(this.directory, name);
      const info = await this.metadata(path);
      const cached = this.index.values.get(name);
      if (cached !== undefined && info?.identity === cached.identity) {
        yield cached;
        continue;
      }
      const content = await readEntirePrivateFile(path);
      if (info === undefined || content === undefined) throw new Error('Notification disappeared during read');
      const value = this.parseNotice(content);
      if (name !== `${key(value.id)}.json` && name !== `${z.uuid().parse(value.id)}.json`) throw new Error('Notification identity mismatch');
      // If saving has been completed after the start of the scan, the saved value has already been passed to the index, so do not overwrite it with what you are reading.
      if (generation !== this.generation || !this.retain(name, value, content.length, info)) complete = false;
      yield { value, recordedAt: info.recordedAt, savedAtNanoseconds: info.savedAtNanoseconds };
    }
    const enumerated = new Set(names);
    for (const [name, cached] of this.index.values) {
      if (!enumerated.has(name)) {
        this.index.cachedBytes -= cached.bytes;
        this.index.values.delete(name);
      }
    }
    if (generation === this.generation) {
      this.index.stamp = stamp;
      this.index.complete = complete;
    } else {
      this.index.complete = false;
    }
  }

  private async metadata(path: string): Promise<NoticeMetadata | undefined> {
    const info = await lstat(path, { bigint: true }).catch((error: unknown) => { if (!hasCode(error, 'ENOENT')) throw error; });
    if (info === undefined) return undefined;
    if (!info.isFile()) throw new Error('Invalid director notification store file');
    return { identity: fileIdentity(info), recordedAt: info.mtime.toISOString(), savedAtNanoseconds: info.mtimeNs };
  }

  /** If the total size of the retained size exceeds the limit, it will not be retained, and if it is held true return. */
  private retain(name: string, value: Notification, bytes: number, metadata: NoticeMetadata): boolean {
    const existing = this.index.values.get(name);
    if (existing !== undefined) {
      this.index.cachedBytes -= existing.bytes;
      this.index.values.delete(name);
    }
    if (this.index.cachedBytes + bytes > MAX_CACHED_NOTIFICATION_BYTES) return false;
    this.index.values.set(name, { value, bytes, ...metadata });
    this.index.cachedBytes += bytes;
    return true;
  }
}
