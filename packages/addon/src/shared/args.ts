// Story args that the editor sets (roadmap M5): a text on the canvas that is the value of an arg is
// edited through the arg, so the Controls panel and the story file follow. Values are plain data.
// Anything in the preview can send args over the channel, and a story file is written from them,
// so one check (`sanitizeArgs`) is used by the manager, the preview and the server.

export type ArgValue = string | number | boolean;
export type Args = Record<string, ArgValue>;

/** The args the editor sets or a page follows (a draft, a save, a document) */
export const MAX_ARGS = 50;
/** The args of a story that are read to be compared or drawn: a story may have many more than the editor sets */
export const MAX_READ_ARGS = 1000;
export const MAX_ARG_TEXT = 2000;

const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);

/** An arg name is written into a story file as an object key, so it has the shape of an identifier */
export const isArgName = (name: unknown): name is string =>
  typeof name === 'string' && /^[A-Za-z_][A-Za-z0-9_]{0,59}$/.test(name) && !FORBIDDEN.has(name);

/**
 * Text that Storybook's channel does not carry as text: it writes a date as a string that looks
 * like an ISO date in UTC and a few other values as `_name_...`, and turns those strings back into
 * the value at the other end. A text of that shape sent as an arg would arrive as a `Date`, a
 * `BigInt` or `NaN`, so it is not an arg value (an edit of such a text stays an override)
 */
const CHANNEL_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/;
const CHANNEL_MARKER =
  /^(_(regexp|date|duplicate|symbol|gsymbol|bigint)_|_(-Infinity|Infinity|NaN|undefined)_$)/;
export const isChannelText = (text: string) =>
  !CHANNEL_DATE.test(text) && !CHANNEL_MARKER.test(text);

/** A value that is plain data a story file can hold and the channel carries as it is: text, a finite number or a boolean */
export const isArgValue = (value: unknown): value is ArgValue =>
  (typeof value === 'string' && value.length <= MAX_ARG_TEXT && isChannelText(value)) ||
  (typeof value === 'number' && Number.isFinite(value)) ||
  typeof value === 'boolean';

/**
 * The valid entries of `input`, in a new object. Anything else (names, values, shapes) is dropped,
 * and so is whatever is past `max` entries (a request that must not lose anything is checked with
 * `isCleanArgs` first)
 */
export function sanitizeArgs(input: unknown, max = MAX_ARGS): Args {
  const out: Args = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  let count = 0;
  for (const [name, value] of Object.entries(input)) {
    if (!isArgName(name) || !isArgValue(value)) continue;
    if (++count > max) break;
    out[name] = value;
  }
  return out;
}

/** Whether `input` is an object of at most `MAX_ARGS` valid entries and nothing else */
export function isCleanArgs(input: unknown): boolean {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  const entries = Object.entries(input);
  return (
    entries.length <= MAX_ARGS &&
    entries.every(([name, value]) => isArgName(name) && isArgValue(value))
  );
}

export const sameArgs = (a: Args | undefined, b: Args | undefined) => {
  const left = Object.entries(a ?? {});
  const right = b ?? {};
  return (
    left.length === Object.keys(right).length &&
    left.every(([name, value]) => Object.hasOwn(right, name) && right[name] === value)
  );
};
