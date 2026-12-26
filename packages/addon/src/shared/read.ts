// Reading what the preview says. The preview is the page's code, and the page can send anything over
// the channel, so every report is rebuilt field by field here before the panel draws it

import { isOverrideSelector } from './overrides.ts';

/** An element of the story, as the preview names it to the panel */
export interface Target {
  selector: string;
  tag: string;
  label: string;
  source?: string;
}

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A string with its line breaks taken out, cut to `max` characters */
export const text = (value: unknown, max: number) =>
  typeof value === 'string' ? value.replace(/[\n\r]+/g, ' ').slice(0, max) : undefined;

/** A whole number from 0 to `max` */
export const count = (value: unknown, max = 1_000_000) =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max
    ? value
    : undefined;

export function readTarget(input: unknown): Target | undefined {
  if (!isObject(input)) return undefined;
  // Not cut: a selector that is cut is another selector (an ancestor's), or none
  const selector = typeof input.selector === 'string' ? input.selector : undefined;
  const tag = typeof input.tag === 'string' && input.tag.length <= 40 ? input.tag : undefined;
  const label = text(input.label, 200);
  if (!selector || !isOverrideSelector(selector) || !tag || !/^[A-Za-z][A-Za-z0-9_-]*$/.test(tag)) {
    return undefined;
  }
  if (label === undefined) return undefined;
  const source = text(input.source, 300);
  return { selector, tag, label, ...(source ? { source } : {}) };
}
