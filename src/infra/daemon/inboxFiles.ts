import { readPrivateFile } from './privateFile.js';

// The text and response will take care of the event meta data with the maximum number of JSON escapes of the 128 characters per text response.
const MAX_INBOX_BYTES = 2 * 1024 * 1024;

export async function readInboxJson(path: string): Promise<unknown> {
  const content = await readPrivateFile(path, MAX_INBOX_BYTES);
  if (content === undefined) throw Object.assign(new Error(`Missing inbox file: ${path}`), { code: 'ENOENT' });
  return JSON.parse(content.toString('utf8')) as unknown;
}
