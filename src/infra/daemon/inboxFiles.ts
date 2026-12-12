import { readPrivateFile } from './privateFile.js';

// Allow event metadata and two 128 Ki-character fields with up to six bytes per JSON escape.
const MAX_INBOX_BYTES = 2 * 1024 * 1024;

export async function readInboxJson(path: string): Promise<unknown> {
  const content = await readPrivateFile(path, MAX_INBOX_BYTES);
  if (content === undefined) throw Object.assign(new Error(`Missing inbox file: ${path}`), { code: 'ENOENT' });
  return JSON.parse(content.toString('utf8')) as unknown;
}
