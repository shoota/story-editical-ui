import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  isStressMode,
  MAX_SOURCE,
  STRESS_MODES,
  type StressMode,
  stressText,
} from '../src/shared/stress.ts';

const MODES = STRESS_MODES.map((mode) => mode.id);
const KANA = /^[\u3041-\u3093]$/u;
const IDEOGRAPH = /^[\u4e00-\u56cf]$/u;
const ARABIC = /^[\u0627-\u0648]$/u;

describe('the modes', () => {
  test('the five modes are known by name, and nothing else is one', () => {
    assert.deepEqual(MODES, ['long', 'empty', 'pseudo', 'cjk', 'rtl']);
    for (const id of MODES) assert.equal(isStressMode(id), true);
    for (const value of [
      'Long',
      'long ',
      '',
      'constructor',
      '__proto__',
      'toString',
      7,
      null,
      undefined,
      {},
    ]) {
      assert.equal(isStressMode(value), false);
    }
  });

  test('each mode has a label and a note a person can read', () => {
    for (const mode of STRESS_MODES) {
      assert.ok(mode.label.length > 0 && mode.note.length > 0);
    }
  });
});

describe('what every mode leaves alone', () => {
  test('a text of spaces only stays, whatever the mode', () => {
    for (const mode of MODES) {
      for (const text of ['', ' ', '   ', '\n\t ', '\u00a0', '\u3000']) {
        assert.equal(stressText(mode, text), text, `${mode} ${JSON.stringify(text)}`);
      }
    }
  });

  test('the spaces around a text stay, so a separator between two elements is still one', () => {
    for (const mode of MODES) {
      const out = stressText(mode, '  \n Hello world \t ');
      assert.ok(out.startsWith('  \n '), mode);
      assert.ok(out.endsWith(' \t '), mode);
    }
  });

  test('a text with no letter is data and stays, except when it is emptied', () => {
    for (const mode of MODES) {
      for (const text of ['42', '$9.99', '12:30', '3 / 5', '--', '100%', '\u2022']) {
        assert.equal(stressText(mode, text), mode === 'empty' ? '' : text, `${mode} ${text}`);
      }
    }
  });

  test('a text longer than the limit stays, and the one at the limit is handled', () => {
    const over = 'a'.repeat(MAX_SOURCE + 1);
    for (const mode of MODES) assert.equal(stressText(mode, over), over, mode);
    const at = 'a'.repeat(MAX_SOURCE);
    for (const mode of MODES) {
      const started = performance.now();
      stressText(mode, at);
      assert.ok(performance.now() - started < 500, mode);
    }
  });

  test('the same text gives the same answer', () => {
    for (const mode of MODES) {
      assert.equal(stressText(mode, 'Save changes'), stressText(mode, 'Save changes'), mode);
    }
  });

  test('a long run of spaces before text is read in bounded time', () => {
    const text = `${' '.repeat(MAX_SOURCE - 2)}x `;
    const started = performance.now();
    for (const mode of MODES) stressText(mode, text);
    assert.ok(performance.now() - started < 500);
  });
});

describe('long', () => {
  test('a short text grows to at least sixty characters and begins as it was', () => {
    const out = stressText('long', 'Buy');
    assert.ok(out.length >= 60 && out.startsWith('Buy and then'), out);
    assert.equal(out.length, 60);
  });

  test('a text of some length is made three times as long', () => {
    const text = 'x'.repeat(40);
    assert.equal(stressText('long', text).length, 120);
  });

  test('a text that is long already stays as long as it is, or grows to the cap and no further', () => {
    const longer = 'word '.repeat(150).trim();
    assert.equal(stressText('long', longer), longer);
    const mid = 'w'.repeat(300);
    const out = stressText('long', mid);
    assert.equal(out.length, 600);
    assert.ok(out.startsWith(mid));
  });

  test('only ASCII is added', () => {
    assert.match(stressText('long', 'Hi'), /^[\x20-\x7e]+$/);
  });
});

describe('empty', () => {
  test('the text goes and the spaces stay', () => {
    assert.equal(stressText('empty', 'Hello'), '');
    assert.equal(stressText('empty', ' Hello '), '  ');
    assert.equal(stressText('empty', '\u00a0Hello'), '\u00a0');
  });
});

describe('pseudo', () => {
  test('letters take their accented look-alike, in brackets, with room for a translation', () => {
    const out = stressText('pseudo', 'Hello world');
    assert.ok(out.startsWith('[') && out.endsWith(']'), out);
    assert.ok(out.length >= 'Hello world'.length * 1.4, out);
    assert.match(out, /~+\]$/);
    assert.ok(!/[a-zA-Z]/.test(out.replace(/[FMQVXmqvx]/g, '')), out);
    assert.equal(
      out.slice(1, 1 + 'Hello world'.length),
      '\u0124\u00e9\u013c\u013c\u00f6 \u0175\u00f6\u0155\u013c\u00f0',
    );
  });

  test('digits, punctuation and letters with no accent stay', () => {
    const out = stressText('pseudo', 'Max 3, ok?');
    // M and x have no look-alike in the table, the a, o and k do
    assert.ok(out.includes('M\u00e5x 3, \u00f6\u0137?'), out);
  });

  test('a letter outside the table is kept', () => {
    assert.ok(stressText('pseudo', '\u00e9a').includes('\u00e9'));
  });

  test('the room is 40% of the text, rounded up, and at least one tilde', () => {
    const tildes = (text: string) => /(~+)\]$/.exec(stressText('pseudo', text))?.[1]?.length;
    assert.equal(tildes('Pay'), 2); // 1.2 up
    assert.equal(tildes('Hello'), 2); // 2 exactly
    assert.equal(tildes('Account settings'), 7); // 6.4 up
    assert.equal(tildes('x'), 1); // 0.4 up, never none
  });
});

const letters = (text: string) => [...text].filter((char) => /\p{L}/u.test(char));
const nonLetters = (text: string) => [...text].filter((char) => !/\p{L}/u.test(char)).join('');

describe('cjk and rtl', () => {
  test('cjk makes every letter a kana or an ideograph, and keeps the rest', () => {
    const text = 'Pay 3 now, ok?';
    const out = stressText('cjk', text);
    assert.equal(nonLetters(out), nonLetters(text));
    assert.equal(letters(out).length, letters(text).length);
    for (const char of letters(out)) assert.ok(KANA.test(char) || IDEOGRAPH.test(char), char);
  });

  test('cjk uses both kana and ideographs on a text of some length', () => {
    const out = stressText('cjk', 'The quick brown fox jumps over the lazy dog');
    assert.ok(letters(out).some((char) => KANA.test(char)));
    assert.ok(letters(out).some((char) => IDEOGRAPH.test(char)));
  });

  test('rtl makes every letter an Arabic letter, and keeps the rest', () => {
    const text = 'Pay 3 now, ok?';
    const out = stressText('rtl', text);
    assert.equal(nonLetters(out), nonLetters(text));
    assert.equal(letters(out).length, letters(text).length);
    for (const char of letters(out)) assert.ok(ARABIC.test(char), char);
  });

  test('a letter of another script is replaced as well, and a pair of code units is one letter', () => {
    assert.equal(letters(stressText('rtl', '\u00e9\u00e8')).length, 2);
    // U+20BB7 is a letter written as a surrogate pair
    const out = stressText('rtl', '\u{20bb7}a');
    assert.equal([...out].length, 2);
    for (const char of out) assert.ok(ARABIC.test(char), char);
  });

  test('an emoji is not a letter, and stays', () => {
    assert.ok(stressText('cjk', 'Hi \u{1f600}').endsWith('\u{1f600}'));
  });

  test('every mode answers with a string, for any text up to the limit', () => {
    const samples = ['a', 'Z', '\u00e9', 'A1', 'x y z', '\u{1f600}x', 'caf\u0065\u0301'];
    for (const mode of MODES as StressMode[]) {
      for (const sample of samples) assert.equal(typeof stressText(mode, sample), 'string');
    }
  });
});
