import { readFile, realpath, stat } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';
import { getProjectRoot } from 'storybook/internal/common';
import { parseDtcg, type TokensJsonMeta } from '../shared/tokens-json.ts';
import { StoryEditorError } from './story-file.ts';

// Reads the tokens file the addon option names, as data: `JSON.parse`, then a walk within limits
// (`shared/tokens-json.ts`). Read-only. The answer is names, descriptions, types and counts; the
// file's own text is not sent, and neither is its path on this machine.

/** A file bigger than this is refused, not cut */
export const MAX_TOKENS_FILE_BYTES = 2_000_000;

/**
 * `file` is relative to `cwd` (the folder Storybook runs in) and is read only when it is a regular
 * file that, with links followed, is inside the project. The messages are fixed: `JSON.parse`
 * quotes the text of the file in its own, and the answer goes to the preview too
 */
export async function readTokensJson(
  file: string,
  prefix: string,
  cwd = process.cwd(),
  root = getProjectRoot(),
): Promise<TokensJsonMeta> {
  const real = await realpath(resolve(cwd, file)).catch(() => {
    throw new StoryEditorError(`${file} was not found`);
  });
  const fromRoot = relative(await realpath(root), real);
  if (isAbsolute(fromRoot) || fromRoot.split(/[\\/]/)[0] === '..') {
    throw new StoryEditorError(`${file} is outside the project`);
  }
  const info = await stat(real);
  if (!info.isFile()) throw new StoryEditorError(`${file} is not a file`);
  if (info.size > MAX_TOKENS_FILE_BYTES) {
    throw new StoryEditorError(
      `${file} is too large (max ${MAX_TOKENS_FILE_BYTES / 1_000_000} MB)`,
    );
  }
  const buffer = await readFile(real);
  // The file can grow between the check and the read
  if (buffer.length > MAX_TOKENS_FILE_BYTES) {
    throw new StoryEditorError(
      `${file} is too large (max ${MAX_TOKENS_FILE_BYTES / 1_000_000} MB)`,
    );
  }
  let json: unknown;
  try {
    json = JSON.parse(buffer.toString('utf8').replace(/^\uFEFF/, ''));
  } catch {
    throw new StoryEditorError(`${file} is not valid JSON`);
  }
  return parseDtcg(json, prefix, file);
}
