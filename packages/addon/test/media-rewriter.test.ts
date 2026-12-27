import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  createMediaRewriter,
  type ListLike,
  type Original,
  originalTextOf,
} from '../src/shared/media-rewriter.ts';
import { MAX_MEDIA_TEXT, MEDIA_FALSE, MEDIA_TRUE } from '../src/shared/media.ts';

const T = MEDIA_TRUE;
const F = MEDIA_FALSE;
const DARK = '(prefers-color-scheme: dark)';

/** A media list that counts how often it is written, as the browser's would */
class List implements ListLike {
  writes = 0;
  private text: string;
  constructor(text: string) {
    this.text = text;
  }
  get mediaText() {
    return this.text;
  }
  set mediaText(next: string) {
    this.writes++;
    this.text = next;
  }
}

const setup = (accepts: (text: string) => boolean = () => true) => {
  const originals = new WeakMap<ListLike, Original>();
  return { originals, rewriter: createMediaRewriter({ originals, accepts }) };
};

describe('putting a media list in and out', () => {
  test('a list is answered, then put back as the page wrote it', () => {
    const { rewriter, originals } = setup();
    const list = new List(DARK);
    assert.deepEqual(rewriter.visit(list, { scheme: 'dark' }, true), {
      named: ['scheme'],
      outcome: 'changed',
    });
    assert.equal(list.mediaText, T);
    assert.equal(originalTextOf(originals, list), DARK);
    rewriter.clear();
    assert.equal(list.mediaText, DARK);
    assert.equal(originalTextOf(originals, list), DARK);
    assert.equal(rewriter.held(), 0);
  });

  test("another emulation is made from the page's text, not from the last answer", () => {
    const { rewriter } = setup();
    const list = new List(DARK);
    rewriter.visit(list, { scheme: 'dark' }, true);
    assert.equal(list.mediaText, T);
    rewriter.visit(list, { scheme: 'light' }, true);
    assert.equal(list.mediaText, F);
    rewriter.clear();
    assert.equal(list.mediaText, DARK);
  });

  test('the same emulation again writes nothing, and says the list is still answered', () => {
    const { rewriter } = setup();
    const list = new List(DARK);
    rewriter.visit(list, { scheme: 'dark' }, true);
    const writes = list.writes;
    assert.equal(rewriter.visit(list, { scheme: 'dark' }, true).outcome, 'changed');
    assert.equal(list.writes, writes);
  });

  test('an emulation that no longer concerns the list puts it back', () => {
    const { rewriter, originals } = setup();
    const list = new List(DARK);
    rewriter.visit(list, { scheme: 'dark' }, true);
    assert.deepEqual(rewriter.visit(list, { motion: 'reduce' }, true), {
      named: ['scheme'],
      outcome: 'none',
    });
    assert.equal(list.mediaText, DARK);
    assert.equal(originals.has(list), false);
    assert.equal(rewriter.held(), 0);
  });

  test('a list that names no feature is not touched', () => {
    const { rewriter } = setup();
    const list = new List('(min-width: 600px)');
    assert.deepEqual(rewriter.visit(list, { scheme: 'dark' }, true), {
      named: [],
      outcome: 'none',
    });
    assert.equal(list.writes, 0);
  });

  test('a value the feature does not have is left as written', () => {
    const { rewriter } = setup();
    const list = new List('(prefers-color-scheme: banana)');
    assert.deepEqual(rewriter.visit(list, { scheme: 'dark' }, true), {
      named: ['scheme'],
      outcome: 'none',
    });
    assert.equal(list.writes, 0);
  });

  test('holding many lists is counted once each, however often they are rewritten', () => {
    const { rewriter } = setup();
    const lists = Array.from({ length: 50 }, () => new List(DARK));
    for (let round = 0; round < 6; round++) {
      const emulation =
        round % 2 === 0 ? { scheme: 'dark' as const } : { scheme: 'light' as const };
      for (const list of lists) rewriter.visit(list, emulation, true);
    }
    assert.equal(rewriter.held(), 50);
    rewriter.clear();
    assert.equal(rewriter.held(), 0);
    assert.ok(lists.every((list) => list.mediaText === DARK));
  });
});

describe('what the page writes over ours', () => {
  test("a text that names a feature is answered from then on, and is the page's when cleared", () => {
    const { rewriter, originals } = setup();
    const list = new List(DARK);
    rewriter.visit(list, { scheme: 'dark' }, true);
    list.mediaText = `${DARK} and (min-width: 5px)`;
    // Until the next visit, what the readers are told is the page's own text, not the old original
    assert.equal(originalTextOf(originals, list), `${DARK} and (min-width: 5px)`);
    rewriter.visit(list, { scheme: 'dark' }, true);
    assert.equal(list.mediaText, `${T} and (min-width: 5px)`);
    assert.equal(originalTextOf(originals, list), `${DARK} and (min-width: 5px)`);
    rewriter.clear();
    assert.equal(list.mediaText, `${DARK} and (min-width: 5px)`);
  });

  test('a text that names nothing stays, and clearing leaves it', () => {
    const { rewriter } = setup();
    const list = new List(DARK);
    rewriter.visit(list, { scheme: 'dark' }, true);
    list.mediaText = '(min-width: 123px)';
    rewriter.visit(list, { scheme: 'dark' }, true);
    assert.equal(list.mediaText, '(min-width: 123px)');
    rewriter.clear();
    assert.equal(list.mediaText, '(min-width: 123px)');
    assert.equal(rewriter.held(), 0);
  });

  test('a page that writes exactly the text we wrote cannot be told from us (a limit)', () => {
    const { rewriter } = setup();
    const list = new List(DARK);
    rewriter.visit(list, { scheme: 'dark' }, true);
    list.mediaText = T;
    // The text is the one that was put there, so it is taken to be ours: the page's earlier text comes back
    rewriter.clear();
    assert.equal(list.mediaText, DARK);
  });
});

describe('what is left as the page wrote it', () => {
  test('a text the browser would not take is put back and counted as skipped', () => {
    const { rewriter, originals } = setup((text) => text !== T);
    const list = new List(DARK);
    assert.equal(rewriter.visit(list, { scheme: 'dark' }, true).outcome, 'skipped');
    assert.equal(list.mediaText, DARK);
    assert.equal(originals.has(list), false);
    assert.equal(rewriter.held(), 0);
  });

  test('past the limit a list is left, and one that held an answer is put back', () => {
    const { rewriter } = setup();
    const first = new List(DARK);
    const second = new List(DARK);
    rewriter.visit(first, { scheme: 'dark' }, true);
    // A new list is not written when the limit is spent
    assert.equal(rewriter.visit(second, { scheme: 'dark' }, false).outcome, 'skipped');
    assert.equal(second.writes, 0);
    // One that holds the answer of this emulation stays
    assert.equal(rewriter.visit(first, { scheme: 'dark' }, false).outcome, 'changed');
    assert.equal(first.mediaText, T);
    // One that holds the answer of another emulation is not left with it
    assert.equal(rewriter.visit(first, { scheme: 'light' }, false).outcome, 'skipped');
    assert.equal(first.mediaText, DARK);
    assert.equal(rewriter.held(), 0);
  });

  test('a text over the limit that names an emulated feature is skipped', () => {
    const { rewriter } = setup();
    const long = new List(`${DARK}${' and (min-width: 1px)'.repeat(200)}`);
    assert.ok(long.mediaText.length > MAX_MEDIA_TEXT);
    assert.equal(rewriter.visit(long, { scheme: 'dark' }, true).outcome, 'skipped');
    assert.equal(long.writes, 0);
  });

  test('a text the page wrote over ours is not written over again when the emulation ends', () => {
    const { rewriter } = setup();
    const list = new List(DARK);
    rewriter.visit(list, { scheme: 'dark' }, true);
    list.mediaText = '(min-width: 1px)';
    const writes = list.writes;
    rewriter.clear();
    assert.equal(list.mediaText, '(min-width: 1px)');
    assert.equal(list.writes, writes);
    assert.equal(rewriter.held(), 0);
  });

  test('a page text that is too long for the emulation to read is no longer held', () => {
    const { rewriter } = setup();
    const list = new List(DARK);
    rewriter.visit(list, { scheme: 'dark' }, true);
    assert.equal(rewriter.held(), 1);
    list.mediaText = `${DARK}${' and (min-width: 1px)'.repeat(200)}`;
    assert.equal(rewriter.visit(list, { scheme: 'dark' }, true).outcome, 'skipped');
    assert.equal(rewriter.held(), 0);
  });

  test('a list whose only test of the new emulation is one it does not decide goes back to what the page wrote', () => {
    const { rewriter } = setup();
    const text = `${DARK}, (prefers-reduced-motion: banana)`;
    const list = new List(text);
    assert.equal(rewriter.visit(list, { scheme: 'dark' }, true).outcome, 'changed');
    assert.notEqual(list.mediaText, text);
    assert.equal(rewriter.visit(list, { motion: 'reduce' }, true).outcome, 'none');
    assert.equal(list.mediaText, text);
    assert.equal(rewriter.held(), 0);
  });

  test('a text over the limit that names only a feature that is not emulated is not a problem', () => {
    const { rewriter } = setup();
    const long = new List(`${DARK}${' and (min-width: 1px)'.repeat(200)}`);
    assert.deepEqual(rewriter.visit(long, { motion: 'reduce' }, true), {
      named: ['scheme'],
      outcome: 'none',
    });
  });
});
