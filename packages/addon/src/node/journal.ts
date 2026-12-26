import { createHash, randomUUID } from 'node:crypto';
import { readFile, realpath, stat, unlink, writeFile } from 'node:fs/promises';
import { relative } from 'node:path';
import type { UndoResult } from '../shared/protocol.ts';
import { resolveStoryFile, StoryEditorError } from './story-file.ts';

// Undo of the files the addon writes (roadmap M6b). Every write goes through `record`, which keeps
// what the file held before (or that there was no file) and a hash of what it holds after. The
// client holds only the id the server issued. `undo` puts the file back only while it still holds
// exactly what the write left: a file that was changed since (by an editor, by the agent, by
// another save) is never touched. The journal lives in memory: a restart forgets it, and a change
// that the agent writes is not in it.

/** How many writes are kept */
export const MAX_JOURNAL_ENTRIES = 20;
/** The largest file that is kept for undo (a bigger one is written, and cannot be undone) */
export const MAX_SNAPSHOT_BYTES = 1_000_000;
/** All the files that are kept, together */
export const MAX_JOURNAL_BYTES = 8_000_000;

interface Entry {
  id: string;
  /** The real path of the file that was written */
  file: string;
  /** What the file held before; `null` when the write created it */
  before: Buffer | null;
  /** The hash of what the file held right after the write */
  afterHash: string;
}

const hash = (content: Buffer) => createHash('sha256').update(content).digest('hex');

async function readOrNull(file: string) {
  try {
    return await readFile(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

/**
 * What the file holds before a write: its bytes, `null` when there is no file, `undefined` when it
 * cannot be kept (not a plain file, too big, unreadable). Never throws: a write goes ahead either way
 */
async function snapshot(file: string): Promise<Buffer | null | undefined> {
  try {
    const info = await stat(file);
    if (!info.isFile() || info.size > MAX_SNAPSHOT_BYTES) return undefined;
    return await readFile(file);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? null : undefined;
  }
}

export interface Journal {
  /**
   * Runs `write`, which writes `file`, and keeps how to take it back. `undoId` is left out when
   * nothing changed, or the file is too big to keep. The caller serializes writes to one file
   */
  record<T>(file: string, write: () => Promise<T>): Promise<{ result: T; undoId?: string }>;
  /** Puts back the file of a write, if it holds what the write left. Throws when it cannot */
  undo(undoId: unknown): Promise<UndoResult>;
}

export function createJournal(cwd = process.cwd(), root?: string): Journal {
  let entries: Entry[] = [];
  const size = () => entries.reduce((sum, entry) => sum + (entry.before?.length ?? 0), 0);

  return {
    async record(file, write) {
      const before = await snapshot(file);
      const result = await write();
      if (before === undefined) return { result };
      try {
        const after = await readOrNull(file);
        if (!after || (before && before.equals(after))) return { result };
        const entry: Entry = {
          id: randomUUID(),
          file: await realpath(file),
          before,
          afterHash: hash(after),
        };
        entries.push(entry);
        while (entries.length > MAX_JOURNAL_ENTRIES || size() > MAX_JOURNAL_BYTES) entries.shift();
        return { result, undoId: entry.id };
      } catch {
        // The write went through: not being able to keep how to take it back must not fail it
        return { result };
      }
    },

    async undo(undoId) {
      const entry = typeof undoId === 'string' ? entries.find((e) => e.id === undoId) : undefined;
      if (!entry) {
        throw new StoryEditorError(
          `Nothing to undo: the server keeps the last ${MAX_JOURNAL_ENTRIES} file changes of a session, and forgets them when it restarts`,
        );
      }
      // The path is checked again as for any other write, and must still be the file that was written
      // (a symlink that now points elsewhere is not followed)
      const file = await resolveStoryFile(entry.file, cwd, root).catch(() => {
        throw new StoryEditorError('The file is gone, so the change was not undone');
      });
      if (file !== entry.file) {
        throw new StoryEditorError('The file is not where it was written, so it was not touched');
      }
      const current = await readOrNull(file);
      if (!current || hash(current) !== entry.afterHash) {
        throw new StoryEditorError(
          'The file has changed since it was written (by an editor, the agent or another save), so it was not touched',
        );
      }
      if (entry.before) await writeFile(file, entry.before);
      else await unlink(file);
      entries = entries.filter((e) => e !== entry);
      return { file: relative(cwd, file), removed: entry.before === null };
    },
  };
}
