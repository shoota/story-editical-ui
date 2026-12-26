// Story args that the editor sets (roadmap M5): a text on the canvas that is the value of an arg is
// edited through the arg, so the Controls panel and the story file follow. Values are plain data.
// Anything in the preview can send args over the channel, and a story file is written from them,
// so one check (`sanitizeArgs`) is used by the manager, the preview and the server.

export type ArgValue = string | number | boolean;
export type Args = Record<string, ArgValue>;

export const MAX_ARGS = 50;
export const MAX_ARG_TEXT = 2000;

const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);

/** An arg name is written into a story file as an object key, so it has the shape of an identifier */
export const isArgName = (name: unknown): name is string =>
  typeof name === 'string' && /^[A-Za-z_][A-Za-z0-9_]{0,59}$/.test(name) && !FORBIDDEN.has(name);

/** A value that is plain data a story file can hold: text, a finite number or a boolean */
export const isArgValue = (value: unknown): value is ArgValue =>
  (typeof value === 'string' && value.length <= MAX_ARG_TEXT) ||
  (typeof value === 'number' && Number.isFinite(value)) ||
  typeof value === 'boolean';

/** The valid entries of `input`, in a new object. Anything else (names, values, shapes) is dropped */
export function sanitizeArgs(input: unknown): Args {
  const out: Args = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  let count = 0;
  for (const [name, value] of Object.entries(input)) {
    if (!isArgName(name) || !isArgValue(value)) continue;
    if (++count > MAX_ARGS) break;
    out[name] = value;
  }
  return out;
}

export const sameArgs = (a: Args | undefined, b: Args | undefined) => {
  const left = Object.entries(a ?? {});
  const right = b ?? {};
  return (
    left.length === Object.keys(right).length &&
    left.every(([name, value]) => Object.hasOwn(right, name) && right[name] === value)
  );
};
