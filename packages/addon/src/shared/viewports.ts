// The widths a story is shown at (feature `viewports`) and the breakpoints the page's stylesheets
// switch at. The preview reads them from `@media` and `@container` conditions; the manager reads
// the preview's answer again with `parseBreakpoints`, because the preview is page code.

/** What a frame may be: narrower is not a screen, wider is not worth the memory */
export const MIN_WIDTH = 120;
export const MAX_WIDTH = 4000;
/** Frames shown at once: each one renders the whole story */
export const MAX_FRAMES = 8;
export const MAX_BREAKPOINTS = 40;
/** The widths that are offered whatever the stylesheets say */
export const PRESETS = [320, 375, 768, 1024, 1280, 1440] as const;
/** Shown when the view opens */
export const DEFAULT_WIDTHS: readonly number[] = [375, 768, 1280];

export type BreakpointKind = 'min' | 'max';
export type BreakpointSource = 'media' | 'container';

export interface Breakpoint {
  /**
   * The width, in whole CSS pixels, at which the condition starts to hold (`min`: the smallest
   * width where it is true) or stops (`max`: the largest width where it is true). One pixel more
   * or less is on the other side, so `width - 1` and `width` (or `width` and `width + 1`) show
   * both looks of the page
   */
  width: number;
  kind: BreakpointKind;
  source: BreakpointSource;
  /** How many style rules sit inside a condition with this breakpoint */
  count: number;
}

const LENGTH = String.raw`(\d+(?:\.\d+)?|\.\d+)(px|em|rem)`;
const FEATURE = String.raw`(?:inline-size|width)`;
// `(min-width: 768px)`
const PREFIXED = new RegExp(`^\\s*(min|max)-${FEATURE}\\s*:\\s*${LENGTH}\\s*$`, 'i');
// `(768px <= width)`, `(400px < width <= 900px)`
const RANGE = new RegExp(
  `^\\s*${LENGTH}\\s*(<=|>=|<|>)\\s*${FEATURE}(?:\\s*(<=|>=|<|>)\\s*${LENGTH})?\\s*$`,
  'i',
);
// `(width >= 768px)`
const COMPARED = new RegExp(`^\\s*${FEATURE}\\s*(<=|>=|<|>)\\s*${LENGTH}\\s*$`, 'i');

/** Media queries measure `em` and `rem` against the initial font size; in a container it is the container's own, which is not known here */
const toPixels = (value: string, unit: string) =>
  Number(value) * (unit.toLowerCase() === 'px' ? 1 : 16);

/** `width >= value`, `width > value`, … as the whole width where the condition flips */
function flip(
  operator: string,
  pixels: number,
): { width: number; kind: BreakpointKind } | undefined {
  let width: number;
  let kind: BreakpointKind;
  switch (operator) {
    case '>=':
      kind = 'min';
      width = Math.ceil(pixels);
      break;
    case '>':
      kind = 'min';
      width = Math.floor(pixels) + 1;
      break;
    case '<=':
      kind = 'max';
      width = Math.floor(pixels);
      break;
    case '<':
      kind = 'max';
      width = Math.ceil(pixels) - 1;
      break;
    default:
      return undefined;
  }
  return Number.isFinite(width) && width >= 1 && width <= 10_000 ? { width, kind } : undefined;
}

/** The comparison read the other way round: `768px <= width` is `width >= 768px` */
const mirror = (operator: string) =>
  ({ '<=': '>=', '>=': '<=', '<': '>', '>': '<' })[operator] as string;

/**
 * The width breakpoints in a media or container condition, such as
 * `(min-width: 768px) and (max-width: 1023.98px)`, `(width >= 48rem)` or
 * `(400px <= width <= 900px)`. Heights, resolutions, `calc()`, viewport units and anything else
 * that is not a plain length in px, em or rem are not breakpoints and are left out
 */
export function breakpointsIn(condition: string): { width: number; kind: BreakpointKind }[] {
  const found: { width: number; kind: BreakpointKind }[] = [];
  if (typeof condition !== 'string' || condition.length > 400) return found;
  const push = (operator: string, value: string, unit: string) => {
    const item = flip(operator, toPixels(value, unit));
    if (item) found.push(item);
  };
  for (const [, inner = ''] of condition.matchAll(/\(([^()]*)\)/g)) {
    let match = PREFIXED.exec(inner);
    if (match) {
      push(match[1]!.toLowerCase() === 'min' ? '>=' : '<=', match[2]!, match[3]!);
      continue;
    }
    match = COMPARED.exec(inner);
    if (match) {
      push(match[1]!, match[2]!, match[3]!);
      continue;
    }
    match = RANGE.exec(inner);
    if (match) {
      // `a <= width` and, after it, `width <= b`
      push(mirror(match[3]!), match[1]!, match[2]!);
      if (match[4] && match[5] && match[6]) push(match[4], match[5], match[6]);
    }
  }
  return found;
}

/**
 * The breakpoints of a set of conditions, with how many style rules each one holds. `contexts`
 * maps what the walk saw (`@media (min-width: 768px)`, `@container card (width > 30em)`, any other
 * at-rule) to the number of style rules inside it. At most `MAX_BREAKPOINTS`, the most used first
 * and then sorted by width
 */
export function tallyBreakpoints(contexts: ReadonlyMap<string, number>): Breakpoint[] {
  const tally = new Map<string, Breakpoint>();
  for (const [context, count] of contexts) {
    const source: BreakpointSource | undefined = context.startsWith('@media ')
      ? 'media'
      : context.startsWith('@container ')
        ? 'container'
        : undefined;
    if (!source) continue;
    for (const { width, kind } of breakpointsIn(context)) {
      const key = `${source}:${kind}:${width}`;
      const item = tally.get(key) ?? { width, kind, source, count: 0 };
      item.count += count;
      tally.set(key, item);
    }
  }
  return [...tally.values()]
    .sort((a, b) => b.count - a.count || a.width - b.width)
    .slice(0, MAX_BREAKPOINTS)
    .sort((a, b) => a.width - b.width || order(a.kind, b.kind) || order(a.source, b.source));
}

const order = (a: string, b: string) => (a === b ? 0 : a < b ? -1 : 1);

/** The two widths that show both looks of the page at a breakpoint, those that a frame may have */
export function widthsAround(breakpoint: Breakpoint): number[] {
  const pair =
    breakpoint.kind === 'min'
      ? [breakpoint.width - 1, breakpoint.width]
      : [breakpoint.width, breakpoint.width + 1];
  return pair.filter((width) => width >= MIN_WIDTH && width <= MAX_WIDTH);
}

/** A width a frame may have, from what was typed: whole pixels, held between the limits. Not a number is `undefined` */
export function clampWidth(input: unknown): number | undefined {
  const value = typeof input === 'string' && input.trim() !== '' ? Number(input) : input;
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(value)));
}

const count = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 1_000_000
    ? value
    : undefined;

/**
 * Reads what the preview said the breakpoints are. A list that is not one is `undefined`; an entry
 * that is not an entry (an odd width, a kind or source that is not one of ours, a count that is
 * not a count) is left out, the others stay. At most `MAX_BREAKPOINTS`, none twice
 */
export function parseBreakpoints(input: unknown): Breakpoint[] | undefined {
  if (!Array.isArray(input)) return undefined;
  const out: Breakpoint[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < Math.min(input.length, MAX_BREAKPOINTS * 2); i++) {
    const item: unknown = input[i];
    if (typeof item !== 'object' || item === null) continue;
    const { width, kind, source, count: rules } = item as Record<string, unknown>;
    if (typeof width !== 'number' || !Number.isInteger(width) || width < 1 || width > 10_000) {
      continue;
    }
    if (kind !== 'min' && kind !== 'max') continue;
    if (source !== 'media' && source !== 'container') continue;
    const n = count(rules);
    if (n === undefined) continue;
    const key = `${source}:${kind}:${width}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ width, kind, source, count: n });
    if (out.length >= MAX_BREAKPOINTS) break;
  }
  return out;
}
