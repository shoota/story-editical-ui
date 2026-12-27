import { count, isObject } from './read.ts';

// Emulating the user's media preferences (feature `mediaEmulation`).
//
// A page cannot be told that the user prefers a dark color scheme, less motion or forced colors,
// but the media queries that ask can be answered: the text of a media query is writable in the
// CSSOM (`MediaList.mediaText`), and the browser evaluates the new text at once. So each test of
// one of these three features in a media query is replaced by a test that is always true or always
// false, and the browser's own evaluator does the rest (`and`, `or`, `not`, lists, nesting).
//
// This file is the text part: which tests there are, what the emulation says about each, and the
// new text. It never builds text from the page's: the only text it writes is the two constants
// below and the original text with some tests cut out of it.

export const MEDIA_KEYS = ['scheme', 'motion', 'forced'] as const;
export type MediaKey = (typeof MEDIA_KEYS)[number];

/** What each feature can be set to; the first is what a user has when nothing is asked for */
export const MEDIA_VALUES = {
  scheme: ['light', 'dark'],
  motion: ['no-preference', 'reduce'],
  forced: ['none', 'active'],
} as const satisfies Record<MediaKey, readonly string[]>;

export type MediaEmulation = {
  scheme?: (typeof MEDIA_VALUES.scheme)[number];
  motion?: (typeof MEDIA_VALUES.motion)[number];
  forced?: (typeof MEDIA_VALUES.forced)[number];
};

/** The media features, by the name a media query uses */
export const MEDIA_FEATURE_NAMES: Record<string, MediaKey> = Object.assign(Object.create(null), {
  'prefers-color-scheme': 'scheme',
  'prefers-reduced-motion': 'motion',
  'forced-colors': 'forced',
});

/** The preference that makes the feature true when a query names it with no value: `(forced-colors)` */
const TRUE_AS_BOOLEAN: Record<MediaKey, string | undefined> = {
  // Every user has a color scheme, so `(prefers-color-scheme)` is true whatever it is
  scheme: undefined,
  motion: 'reduce',
  forced: 'active',
};

/** A test that is always true, and one that is always false: valid wherever a media feature test is */
export const MEDIA_TRUE = '(min-width: 0px)';
export const MEDIA_FALSE = '(not (min-width: 0px))';

/** A media query longer than this that names one of the features is not rewritten */
export const MAX_MEDIA_TEXT = 2000;

/** Whether `value` is one of what `key` can be set to */
export const isMediaValue = (key: MediaKey, value: unknown): boolean =>
  typeof value === 'string' && (MEDIA_VALUES[key] as readonly string[]).includes(value);

/** What came over the channel as an emulation: the known keys with a known value, nothing else */
export function normalizeMedia(input: unknown): MediaEmulation {
  try {
    if (!isObject(input)) return {};
    const result: MediaEmulation = {};
    for (const key of MEDIA_KEYS) {
      // Own properties only: `__proto__` and `toString` are no setting
      if (!Object.prototype.hasOwnProperty.call(input, key)) continue;
      const value = input[key];
      if (isMediaValue(key, value)) (result as Record<string, unknown>)[key] = value;
    }
    return result;
  } catch {
    return {}; // a revoked proxy, a getter that throws
  }
}

export const isEmptyMedia = (emulation: MediaEmulation) =>
  MEDIA_KEYS.every((key) => emulation[key] === undefined);

/** The same emulation, as one text that can be compared */
export const mediaKey = (emulation: MediaEmulation) =>
  MEDIA_KEYS.map((key) => emulation[key] ?? '').join('|');

/** Lower case as a media query is: A to Z only (the browser does not fold `\u212A` into `k`) */
const lowerAscii = (text: string) => text.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());

/** Which features a media query names (a quick look, before the query is read; a long one is looked at too) */
export function namedFeatures(text: string): MediaKey[] {
  const lower = lowerAscii(text);
  return Object.keys(MEDIA_FEATURE_NAMES)
    .filter((name) => lower.includes(name))
    .map((name) => MEDIA_FEATURE_NAMES[name]!);
}

/**
 * The test inside one pair of parentheses, as the emulation answers it: `true`, `false`, or
 * undefined when it is not a test that the emulation decides (another feature, a feature that is
 * not emulated, a value the feature does not have)
 */
function answer(inner: string, emulation: MediaEmulation): boolean | undefined {
  const colon = inner.indexOf(':');
  const name = lowerAscii((colon < 0 ? inner : inner.slice(0, colon)).trim());
  const key = MEDIA_FEATURE_NAMES[name];
  if (key === undefined) return undefined;
  const emulated = emulation[key];
  if (emulated === undefined) return undefined;
  if (colon < 0) {
    const wanted = TRUE_AS_BOOLEAN[key];
    return wanted === undefined ? true : emulated === wanted;
  }
  const value = lowerAscii(inner.slice(colon + 1).trim());
  // A value the feature does not have is invalid in the browser's own reading; it is left as written
  if (!isMediaValue(key, value)) return undefined;
  return emulated === value;
}

/**
 * The media query `text` with every test of an emulated feature replaced by the constant that the
 * emulation gives it, or undefined when there is nothing to replace. The text is read once, from
 * left to right, with a stack of the open parentheses; a test is a pair with no other pair in it.
 */
export function rewriteMediaText(text: string, emulation: MediaEmulation): string | undefined {
  if (text.length > MAX_MEDIA_TEXT || isEmptyMedia(emulation)) return undefined;
  let out = '';
  let last = 0;
  let changed = false;
  // The position of each open parenthesis, and whether another pair has been inside it
  const open: number[] = [];
  const nested: boolean[] = [];
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '(') {
      if (nested.length > 0) nested[nested.length - 1] = true;
      open.push(i);
      nested.push(false);
    } else if (char === ')') {
      const start = open.pop();
      const hadPair = nested.pop();
      if (start === undefined || hadPair) continue;
      const decided = answer(text.slice(start + 1, i), emulation);
      if (decided === undefined) continue;
      out += text.slice(last, start) + (decided ? MEDIA_TRUE : MEDIA_FALSE);
      last = i + 1;
      changed = true;
    }
  }
  return changed ? out + text.slice(last) : undefined;
}

/** What the browser itself prefers, as the preview read it from `matchMedia` */
export type MediaReal = { [K in MediaKey]: (typeof MEDIA_VALUES)[K][number] };

/** What the preview says after it has applied an emulation */
export interface MediaReport {
  /** What is in force now (the preview's own reading of the request) */
  emulation: MediaEmulation;
  /** What the browser prefers, whatever is emulated */
  real: MediaReal;
  /** How many media queries name each feature, in the page's own text */
  named: Record<MediaKey, number>;
  /** How many of them the emulation changed */
  changed: number;
  /** Media queries the preview left as they were: too long, or the browser would not take the new text, or past the limit */
  skipped: number;
  /** Style sheets that the browser would not let the page read (their media queries are not seen, except the sheet's own) */
  unreadable: number;
  /** Rules nested deeper than the walk follows */
  tooDeep: number;
}

const MAX_NAMED = 1_000_000;

/** Whether the emulation of a report is one that the panel can show */
export function parseMediaReport(input: unknown): MediaReport | undefined {
  try {
    if (!isObject(input) || !isObject(input.real) || !isObject(input.named)) return undefined;
    const real = {} as Record<string, string>;
    for (const key of MEDIA_KEYS) {
      const value = Object.prototype.hasOwnProperty.call(input.real, key)
        ? input.real[key]
        : undefined;
      if (!isMediaValue(key, value)) return undefined;
      real[key] = value as string;
    }
    const named = {} as Record<MediaKey, number>;
    for (const key of MEDIA_KEYS) {
      const value = Object.prototype.hasOwnProperty.call(input.named, key)
        ? count(input.named[key], MAX_NAMED)
        : undefined;
      if (value === undefined) return undefined;
      named[key] = value;
    }
    const changed = count(input.changed, MAX_NAMED);
    const skipped = count(input.skipped, MAX_NAMED);
    const unreadable = count(input.unreadable, MAX_NAMED);
    const tooDeep = count(input.tooDeep, MAX_NAMED);
    if (
      changed === undefined ||
      skipped === undefined ||
      unreadable === undefined ||
      tooDeep === undefined
    ) {
      return undefined;
    }
    return {
      emulation: normalizeMedia(input.emulation),
      real: real as MediaReal,
      named,
      changed,
      skipped,
      unreadable,
      tooDeep,
    };
  } catch {
    return undefined;
  }
}
