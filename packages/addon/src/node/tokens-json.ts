import { constants } from 'node:fs';
import { type FileHandle, open, realpath } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';
import { getProjectRoot } from 'storybook/internal/common';
import { parseDtcg, type TokensJsonMeta } from '../shared/tokens-json.ts';
import { StoryEditorError } from './story-file.ts';

// Reads the tokens file the addon option names, as data: `JSON.parse`, then a walk within limits
// (`shared/tokens-json.ts`). Read-only. The answer is names, descriptions, types and counts; the
// file's own text is not sent, and neither is its path on this machine.

/** A file bigger than this is refused, not cut */
export const MAX_TOKENS_FILE_BYTES = 2_000_000;

const tooLarge = (file: string) =>
  new StoryEditorError(`${file} is too large (max ${MAX_TOKENS_FILE_BYTES / 1_000_000} MB)`);

/** The whole file, or nothing when it is longer than `max` bytes (it can grow while it is read) */
/** The bytes of the file, or nothing when there are more than `max` (exported for the tests) */
export async function readUpTo(handle: Pick<FileHandle, 'read'>, max: number) {
  const buffer = Buffer.allocUnsafe(max + 1);
  let length = 0;
  while (length <= max) {
    const { bytesRead } = await handle.read(buffer, length, max + 1 - length, length);
    if (bytesRead === 0) break;
    length += bytesRead;
  }
  return length > max ? undefined : buffer.subarray(0, length);
}

/**
 * `file` is relative to `cwd` (the folder Storybook runs in) and is read only when it is a regular
 * file that, with links followed, is inside the project. The messages are fixed: `JSON.parse`
 * quotes the text of the file in its own, and the answer goes to the preview too.
 *
 * The check is of the path, and the read is of what was opened: the file is opened without
 * following a link at the end of its path (and without waiting for a writer, were it turned into a
 * pipe), looked at through the handle (a regular file, not too large), and the path is checked
 * again before it is read, so that a folder that was swapped for a link in between is noticed. This
 * guards against a link that leads out of the project, not against someone who can write in it
 * (they could write the file itself). `afterOpen` is for tests.
 */
export async function readTokensJson(
  file: string,
  prefix: string,
  cwd = process.cwd(),
  root = getProjectRoot(),
  afterOpen?: () => Promise<void>,
): Promise<TokensJsonMeta> {
  const real = await realpath(resolve(cwd, file)).catch((error: NodeJS.ErrnoException) => {
    throw new StoryEditorError(
      error?.code === 'ENOENT' || error?.code === 'ENOTDIR'
        ? `${file} was not found`
        : `${file} could not be read`,
    );
  });
  const fromRoot = relative(await realpath(root), real);
  if (isAbsolute(fromRoot) || fromRoot.split(/[\\/]/)[0] === '..') {
    throw new StoryEditorError(`${file} is outside the project`);
  }
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
  const handle = await open(real, flags).catch(() => {
    throw new StoryEditorError(`${file} could not be read`);
  });
  let buffer: Buffer | undefined;
  try {
    const info = await handle.stat();
    if (!info.isFile()) throw new StoryEditorError(`${file} is not a file`);
    if (info.size > MAX_TOKENS_FILE_BYTES) throw tooLarge(file);
    await afterOpen?.();
    if ((await realpath(real).catch(() => undefined)) !== real) {
      throw new StoryEditorError(`${file} changed while it was being read`);
    }
    buffer = await readUpTo(handle, MAX_TOKENS_FILE_BYTES);
  } finally {
    await handle.close();
  }
  if (!buffer) throw tooLarge(file);
  let json: unknown;
  try {
    json = JSON.parse(buffer.toString('utf8').replace(/^\uFEFF/, ''));
  } catch {
    throw new StoryEditorError(`${file} is not valid JSON`);
  }
  return parseDtcg(json, prefix, file);
}

/**
 * What answers a request for the file. A request that comes while a read is in flight shares it
 * (the picker asks each time it opens, and a page that sends many would otherwise read the file
 * as many times), and a read that failed is told once in the terminal until one succeeds (the
 * same message each time the picker opens is not news). Only what the reader says on purpose
 * (`StoryEditorError`) is told here; anything else is the caller's to log.
 */
export function tokensJsonReader(
  read: () => Promise<TokensJsonMeta>,
  tell: (message: string) => void,
) {
  let inFlight: Promise<TokensJsonMeta> | undefined;
  const told = new Set<string>();
  return async () => {
    inFlight ??= read().finally(() => {
      inFlight = undefined;
    });
    try {
      const meta = await inFlight;
      told.clear();
      return meta;
    } catch (error) {
      if (error instanceof StoryEditorError && !told.has(error.message)) {
        told.add(error.message);
        tell(error.message);
      }
      throw error;
    }
  };
}
