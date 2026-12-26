import assert from 'node:assert/strict';
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  symlink,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import {
  createJournal,
  MAX_JOURNAL_BYTES,
  MAX_JOURNAL_ENTRIES,
  MAX_SNAPSHOT_BYTES,
} from '../src/node/journal.ts';

const project = async () => {
  const dir = await mkdtemp(join(tmpdir(), 'story-editor-journal-'));
  await mkdir(join(dir, 'src'));
  // The temp directory can itself be reached through a link (macOS: /var is /private/var)
  const { realpath } = await import('node:fs/promises');
  const real = await realpath(dir);
  return { dir: real, journal: createJournal(real, real) };
};
const exists = (file: string) =>
  access(file).then(
    () => true,
    () => false,
  );

describe('journal', () => {
  test('an edit is taken back byte for byte, bytes that are not text included', async () => {
    const { dir, journal } = await project();
    const file = join(dir, 'src/A.stories.tsx');
    const original = Buffer.from([0x65, 0x78, 0xff, 0xfe, 0x0a, 0x00, 0xc3, 0x28]);
    await writeFile(file, original);
    const { result, undoId } = await journal.record(file, async () => {
      await writeFile(file, 'export default {};\n');
      return 'wrote';
    });
    assert.equal(result, 'wrote');
    assert.ok(undoId);
    assert.deepEqual(await journal.undo(undoId), { file: 'src/A.stories.tsx', removed: false });
    assert.deepEqual(await readFile(file), original);
    // Once is enough
    await assert.rejects(journal.undo(undoId), /Nothing to undo/);
  });

  test('a file that a write created is deleted, and only while it is what the write left', async () => {
    const { dir, journal } = await project();
    const file = join(dir, 'src/New.stories.tsx');
    const { undoId } = await journal.record(file, () => writeFile(file, 'a\n'));
    assert.deepEqual(await journal.undo(undoId), { file: 'src/New.stories.tsx', removed: true });
    assert.equal(await exists(file), false);

    const again = await journal.record(file, () => writeFile(file, 'a\n'));
    await writeFile(file, 'a person typed here\n');
    await assert.rejects(journal.undo(again.undoId), /has changed since/);
    assert.equal(await readFile(file, 'utf8'), 'a person typed here\n');
  });

  test('a file that changed after the write is not touched', async () => {
    const { dir, journal } = await project();
    const file = join(dir, 'src/A.stories.tsx');
    await writeFile(file, 'one\n');
    const { undoId } = await journal.record(file, () => writeFile(file, 'two\n'));
    await writeFile(file, 'two, then three\n');
    await assert.rejects(journal.undo(undoId), /has changed since/);
    assert.equal(await readFile(file, 'utf8'), 'two, then three\n');
    // Put back by hand to what the write left, and it can be undone
    await writeFile(file, 'two\n');
    await journal.undo(undoId);
    assert.equal(await readFile(file, 'utf8'), 'one\n');
  });

  test('writes of one file are taken back from the last one', async () => {
    const { dir, journal } = await project();
    const file = join(dir, 'src/A.stories.tsx');
    await writeFile(file, 'zero\n');
    const first = await journal.record(file, () => writeFile(file, 'one\n'));
    const second = await journal.record(file, () => writeFile(file, 'two\n'));
    await assert.rejects(journal.undo(first.undoId), /has changed since/);
    await journal.undo(second.undoId);
    assert.equal(await readFile(file, 'utf8'), 'one\n');
    await journal.undo(first.undoId);
    assert.equal(await readFile(file, 'utf8'), 'zero\n');
  });

  test('a write that changed nothing, or failed, leaves nothing to undo', async () => {
    const { dir, journal } = await project();
    const file = join(dir, 'src/A.stories.tsx');
    await writeFile(file, 'same\n');
    const same = await journal.record(file, () => writeFile(file, 'same\n'));
    assert.equal(same.undoId, undefined);
    await assert.rejects(
      journal.record(file, async () => {
        await writeFile(file, 'half\n');
        throw new Error('boom');
      }),
      /boom/,
    );
    // The failed write is not in the journal either
    assert.equal(await readFile(file, 'utf8'), 'half\n');
  });

  test('what is not an id the server gave is refused', async () => {
    const { journal } = await project();
    for (const bad of [
      undefined,
      null,
      5,
      {},
      [],
      '',
      '__proto__',
      'constructor',
      'x'.repeat(5000),
    ]) {
      await assert.rejects(journal.undo(bad), /Nothing to undo/);
    }
  });

  test('a file that is gone, or that a link now points elsewhere from, is not followed', async () => {
    const { dir, journal } = await project();
    const file = join(dir, 'src/A.stories.tsx');
    const other = join(dir, 'src/B.stories.tsx');
    await writeFile(file, 'one\n');
    await writeFile(other, 'other\n');
    const { undoId } = await journal.record(file, () => writeFile(file, 'two\n'));
    // The path becomes a link to another story file whose content is not touched
    await rename(file, join(dir, 'src/A.moved'));
    await symlink(other, file);
    await assert.rejects(journal.undo(undoId), /not where it was written|has changed/);
    assert.equal(await readFile(other, 'utf8'), 'other\n');
    await unlink(file);
    await assert.rejects(journal.undo(undoId), /is gone/);
  });

  test('a file that is not a story file is not written, whatever the journal holds', async () => {
    const { dir, journal } = await project();
    const file = join(dir, 'src/notes.txt');
    await writeFile(file, 'one\n');
    const { undoId } = await journal.record(file, () => writeFile(file, 'two\n'));
    await assert.rejects(journal.undo(undoId), /story files|is gone/);
    assert.equal(await readFile(file, 'utf8'), 'two\n');
  });

  test('only the last writes are kept, and a file that is too big is written but not kept', async () => {
    const { dir, journal } = await project();
    const file = join(dir, 'src/A.stories.tsx');
    await writeFile(file, '0');
    const ids: (string | undefined)[] = [];
    for (let n = 1; n <= MAX_JOURNAL_ENTRIES + 3; n++) {
      ids.push((await journal.record(file, () => writeFile(file, String(n)))).undoId);
    }
    await assert.rejects(journal.undo(ids[0]), /Nothing to undo/);
    await journal.undo(ids.at(-1));
    assert.equal(await readFile(file, 'utf8'), String(MAX_JOURNAL_ENTRIES + 2));

    const big = join(dir, 'src/Big.stories.tsx');
    await writeFile(big, 'x'.repeat(MAX_SNAPSHOT_BYTES + 1));
    const kept = await journal.record(big, () => writeFile(big, 'small'));
    assert.equal(kept.undoId, undefined);

    // Together they stay under a limit: the oldest are forgotten first
    const heavy = join(dir, 'src/Heavy.stories.tsx');
    const chunk = 'y'.repeat(900_000);
    await writeFile(heavy, chunk);
    const heavyIds: (string | undefined)[] = [];
    for (let n = 0; n < 12; n++) {
      heavyIds.push((await journal.record(heavy, () => writeFile(heavy, chunk + n))).undoId);
    }
    assert.ok(heavyIds.every((id) => typeof id === 'string'));
    await assert.rejects(journal.undo(heavyIds[0]), /Nothing to undo/);
    await journal.undo(heavyIds.at(-1));
    assert.equal(await readFile(heavy, 'utf8'), chunk + 10);
  });
  test('what the journal cannot keep does not fail a write', async () => {
    const { dir, journal } = await project();
    // A directory where the file is meant to be: nothing to read before the write
    const folder = join(dir, 'src/Folder.stories.tsx');
    await mkdir(folder);
    const first = await journal.record(folder, async () => 'ran');
    assert.deepEqual(first, { result: 'ran' });
    // A write that leaves a directory behind: the journal cannot read what the write left, and the
    // write has gone through
    const file = join(dir, 'src/A.stories.tsx');
    await writeFile(file, 'a\n');
    const second = await journal.record(file, async () => {
      await unlink(file);
      await mkdir(file);
      return 'done';
    });
    assert.deepEqual(second, { result: 'done' });
  });
});
