// The text of the content stress view (feature `contentStress`): the copy of a story, made harder
// on its layout. Every function here is pure and bounded, because the text it is given is whatever
// the page holds. No text of a real language is stored: the letters of the other scripts are made
// from the code points of their blocks, so the result reads as no language but has the metrics of
// the script (width, height, direction).

export type StressMode = 'long' | 'empty' | 'pseudo' | 'cjk' | 'rtl';

export const STRESS_MODES: readonly { id: StressMode; label: string; note: string }[] = [
  { id: 'long', label: 'Long', note: 'three times as long, at least 60 characters' },
  { id: 'empty', label: 'Empty', note: 'no text at all' },
  { id: 'pseudo', label: 'Pseudo-localized', note: 'accented letters, 40% longer, in brackets' },
  { id: 'cjk', label: 'CJK', note: 'kana and Chinese characters, one for each letter' },
  { id: 'rtl', label: 'Right-to-left', note: 'Arabic letters, one for each letter' },
];

export const isStressMode = (value: unknown): value is StressMode =>
  typeof value === 'string' && STRESS_MODES.some((mode) => mode.id === value);

/** A text longer than this is left as it is: it is not copy, and the work is bounded */
export const MAX_SOURCE = 20_000;
/** The text nodes of a page that are handled: the first ones in document order */
export const MAX_NODES = 50_000;
/** What `long` aims for: three times the text, at least this many characters, at most this many (or the text itself, if longer) */
const LONG_MIN = 60;
const LONG_FACTOR = 3;
const LONG_CAP = 600;
const FILLER = ' and then a good deal more text that keeps going on';
/** How much longer the pseudo-localized text is: the usual allowance for a translation */
const PSEUDO_GROWTH = 0.4;

const LETTER = /\p{L}/u;

// Letters with an accented look-alike, the usual pseudo-localization table (the others stay as
// they are). Written as code points so that this file is plain ASCII
const PSEUDO_FROM = 'AaBbCcDdEeGgHhIiJjKkLlNnOoPpRrSsTtUuWwYyZz';
const PSEUDO_TO = [
  0x00c5, 0x00e5, 0x00df, 0x0180, 0x00c7, 0x00e7, 0x00d0, 0x00f0, 0x00c9, 0x00e9, 0x011c, 0x011d,
  0x0124, 0x0125, 0x00cc, 0x00ee, 0x0134, 0x0135, 0x0136, 0x0137, 0x013b, 0x013c, 0x00d1, 0x00f1,
  0x00d6, 0x00f6, 0x00de, 0x00fe, 0x0154, 0x0155, 0x0160, 0x0161, 0x0164, 0x0163, 0x00db, 0x00fb,
  0x0174, 0x0175, 0x00dd, 0x00fd, 0x017d, 0x017e,
];
const PSEUDO = new Map<string, string>(
  [...PSEUDO_FROM].map((letter, i) => [letter, String.fromCodePoint(PSEUDO_TO[i] ?? 0)]),
);

/** A kana for every third letter and an ideograph for the others, by the letter and its place */
const cjkLetter = (code: number, place: number) =>
  place % 3 === 0
    ? String.fromCodePoint(0x3041 + ((code + place) % 83))
    : String.fromCodePoint(0x4e00 + ((code * 31 + place * 17) % 2000));

/** An Arabic letter (U+0627 to U+0648) by the letter and its place */
const rtlLetter = (code: number, place: number) =>
  String.fromCodePoint(0x0627 + ((code * 7 + place) % 34));

/** Every letter of the text through `replace`, the rest (spaces, digits, punctuation) as it is */
function replaceLetters(text: string, replace: (code: number, place: number) => string): string {
  let out = '';
  let place = 0;
  for (const char of text) {
    out += LETTER.test(char) ? replace(char.codePointAt(0) ?? 0, place++) : char;
  }
  return out;
}

/**
 * The text as the mode would have it. The spaces around the text stay (a `{' '}` between two
 * elements is part of the layout), a text of spaces only stays, and so does a text with no letter
 * in it (a count, a price, a time is data and not copy), except in `empty`. The same text always
 * gives the same answer
 */
export function stressText(mode: StressMode, text: string): string {
  if (text.length > MAX_SOURCE) return text;
  const core = text.trim();
  if (core === '') return text;
  const lead = text.slice(0, text.length - text.trimStart().length);
  const trail = text.slice(text.trimEnd().length);
  if (mode === 'empty') return lead + trail;
  if (!LETTER.test(core)) return text;
  switch (mode) {
    case 'long': {
      const target = Math.min(
        Math.max(LONG_MIN, core.length * LONG_FACTOR),
        Math.max(core.length, LONG_CAP),
      );
      if (core.length >= target) return text;
      let out = core;
      while (out.length < target) out += FILLER;
      return lead + out.slice(0, target) + trail;
    }
    case 'pseudo': {
      let mapped = '';
      for (const char of core) mapped += PSEUDO.get(char) ?? char;
      const pad = '~'.repeat(Math.max(1, Math.ceil(core.length * PSEUDO_GROWTH)));
      return `${lead}[${mapped} ${pad}]${trail}`;
    }
    case 'cjk':
      return lead + replaceLetters(core, cjkLetter) + trail;
    case 'rtl':
      return lead + replaceLetters(core, rtlLetter) + trail;
    default:
      return text;
  }
}
