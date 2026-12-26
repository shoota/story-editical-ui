// WCAG 2 contrast between text and its background (feature `contrast`).
//
// Every text is one of three things: it passes, it fails, or the check cannot tell (a gradient or an
// image behind it, an opacity, a filter, a blend mode, something on top of it). A ratio is reported
// only when both colors are fully known, because a ratio that is only probably right is worse than
// none. The numbers here are pure; reading the page is `preview/contrast.ts`.

import { isOverrideSelector } from './overrides.ts';
import { isTokenName } from './tokens.ts';

export const LEVELS = ['AA', 'AAA'] as const;
export type Level = (typeof LEVELS)[number];

export const isLevel = (value: unknown): value is Level =>
  typeof value === 'string' && (LEVELS as readonly string[]).includes(value);

/** Channels 0 to 255, alpha 0 to 1 */
export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

const linear = (value: number) => {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** Relative luminance of an opaque color (alpha is not looked at: composite first) */
export const luminance = ({ r, g, b }: Rgba) =>
  0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);

/** The ratio of two opaque colors, 1 to 21, not rounded */
export function contrastRatio(a: Rgba, b: Rgba) {
  const first = luminance(a);
  const second = luminance(b);
  const [light, dark] = first >= second ? [first, second] : [second, first];
  return (light + 0.05) / (dark + 0.05);
}

/** `top` laid over `bottom` */
export function composite(top: Rgba, bottom: Rgba): Rgba {
  const a = top.a + bottom.a * (1 - top.a);
  if (a <= 0) return { r: 0, g: 0, b: 0, a: 0 };
  const mix = (t: number, b: number) => (t * top.a + b * bottom.a * (1 - top.a)) / a;
  return { r: mix(top.r, bottom.r), g: mix(top.g, bottom.g), b: mix(top.b, bottom.b), a };
}

/** Large text is 24px or more, or 18.66px (14pt) or more in bold */
export const isLargeText = (sizePx: number, weight: number) =>
  sizePx >= 24 || (sizePx >= 18.66 && weight >= 700);

/** What the level asks of a text of this size */
export const requiredRatio = (level: Level, large: boolean) =>
  level === 'AAA' ? (large ? 4.5 : 7) : large ? 3 : 4.5;

/** Compared as it is, never as it is shown: 4.499 does not pass 4.5 */
export const passes = (ratio: number, required: number) => ratio >= required;

/** For display: cut, not rounded, so that a ratio that fails is never shown as the one that passes */
export const formatRatio = (ratio: number) => (Math.floor(ratio * 100) / 100).toFixed(2);

const hex = (value: number) =>
  Math.min(255, Math.max(0, Math.round(value)))
    .toString(16)
    .padStart(2, '0');
export const toHex = ({ r, g, b }: Rgba) => `#${hex(r)}${hex(g)}${hex(b)}`;

/** The distance between two colors, to put the nearest token first */
export const colorDistance = (a: Rgba, b: Rgba) => Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);

// ---- What the preview reports ----------------------------------------------------------------

/** Why a text was not given a ratio */
export const UNKNOWN_REASONS = [
  'background-image',
  'opacity',
  'blend-or-filter',
  'text-clip',
  'text-fill',
  'covered',
  'shadow',
  'outside',
  'svg',
  'color',
] as const;
export type UnknownReason = (typeof UNKNOWN_REASONS)[number];

export const MAX_FAILING = 100;
export const MAX_UNKNOWN_ROWS = 50;
export const MAX_SUGGESTIONS = 3;
/** Elements looked at in one scan, and tokens tried against one failing text */
export const MAX_SCANNED = 3000;
export const MAX_CANDIDATES = 1500;

export interface ContrastTarget {
  selector: string;
  tag: string;
  label: string;
  source?: string;
}

export interface TokenSuggestion {
  /** Which color of the pair the token would replace */
  side: 'text' | 'background';
  name: string;
  /** What it comes to where the text is, as `#rrggbb` */
  color: string;
  ratio: number;
}

export interface ContrastRow {
  target: ContrastTarget;
  /** The start of the text */
  text: string;
  /** The colors as they come together on the page, as `#rrggbb` */
  fg: string;
  bg: string;
  ratio: number;
  required: number;
  large: boolean;
  size: number;
  weight: number;
  suggestions: TokenSuggestion[];
  /** The element that paints the background, when it is in the story and is the only layer */
  bgTarget?: ContrastTarget;
}

export interface UnknownRow {
  target: ContrastTarget;
  reason: UnknownReason;
}

export interface ContrastReport {
  storyId: string;
  level: Level;
  /** Texts looked at: passing + failing + unknown */
  scanned: number;
  passing: number;
  /** Disabled controls, which WCAG does not ask anything of */
  exempt: number;
  /** Judged against the browser's canvas color: no element behind the text paints a background */
  onCanvas: number;
  /** Judged without the check for something painted over or under it: the text is not on the screen */
  offscreen: number;
  failing: ContrastRow[];
  /** All the texts that fail, of which `failing` lists the first `MAX_FAILING` */
  failingCount: number;
  unknownCount: number;
  unknownByReason: { reason: UnknownReason; count: number }[];
  unknown: UnknownRow[];
  /** The scan stopped at its limit of elements or of time */
  truncated: boolean;
}

// ---- Reading what the preview says: the page's code can send anything ---------------------------

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const text = (value: unknown, max: number) =>
  typeof value === 'string' ? value.replace(/[\n\r]+/g, ' ').slice(0, max) : undefined;

const count = (value: unknown, max = 1_000_000) =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max
    ? value
    : undefined;

const HEX = /^#[0-9a-f]{6}$/;

function readTarget(input: unknown): ContrastTarget | undefined {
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

function readSuggestion(input: unknown): TokenSuggestion | undefined {
  if (!isObject(input)) return undefined;
  const { side, name, color, ratio } = input;
  if (side !== 'text' && side !== 'background') return undefined;
  if (typeof name !== 'string' || !isTokenName(name)) return undefined;
  if (typeof color !== 'string' || !HEX.test(color)) return undefined;
  if (typeof ratio !== 'number' || !Number.isFinite(ratio) || ratio < 1 || ratio > 21) {
    return undefined;
  }
  return { side, name, color, ratio };
}

function readRow(input: unknown): ContrastRow | undefined {
  if (!isObject(input)) return undefined;
  const target = readTarget(input.target);
  const { fg, bg, ratio, required, large, size, weight } = input;
  if (!target) return undefined;
  if (typeof fg !== 'string' || !HEX.test(fg) || typeof bg !== 'string' || !HEX.test(bg)) {
    return undefined;
  }
  if (typeof ratio !== 'number' || !Number.isFinite(ratio) || ratio < 1 || ratio > 21) {
    return undefined;
  }
  if (typeof required !== 'number' || ![3, 4.5, 7].includes(required)) return undefined;
  if (typeof large !== 'boolean') return undefined;
  if (typeof size !== 'number' || !Number.isFinite(size) || size < 0 || size > 1000) {
    return undefined;
  }
  if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 1 || weight > 1000) {
    return undefined;
  }
  const suggestions = (Array.isArray(input.suggestions) ? input.suggestions : [])
    .slice(0, MAX_SUGGESTIONS * 2)
    .map(readSuggestion)
    .filter((item): item is TokenSuggestion => item !== undefined);
  const bgTarget = input.bgTarget === undefined ? undefined : readTarget(input.bgTarget);
  return {
    target,
    text: text(input.text, 60) ?? '',
    fg,
    bg,
    ratio,
    required,
    large,
    size,
    weight,
    suggestions,
    ...(bgTarget ? { bgTarget } : {}),
  };
}

/**
 * The answer of the preview, reduced to the shape the panel draws. Rows that are not what they
 * should be are dropped one by one; a report that is not an object at all is refused
 */
export function parseContrastReport(input: unknown): ContrastReport | undefined {
  try {
    if (!isObject(input)) return undefined;
    const storyId = text(input.storyId, 400);
    if (!storyId || !isLevel(input.level)) return undefined;
    const scanned = count(input.scanned);
    const passing = count(input.passing);
    const exempt = count(input.exempt);
    const onCanvas = count(input.onCanvas);
    const offscreen = count(input.offscreen);
    const unknownCount = count(input.unknownCount);
    const failingCount = count(input.failingCount);
    if (
      failingCount === undefined ||
      onCanvas === undefined ||
      offscreen === undefined ||
      scanned === undefined ||
      passing === undefined ||
      exempt === undefined ||
      unknownCount === undefined
    ) {
      return undefined;
    }
    const failing = (Array.isArray(input.failing) ? input.failing : [])
      .slice(0, MAX_FAILING)
      .map(readRow)
      .filter((row): row is ContrastRow => row !== undefined);
    const unknown = (Array.isArray(input.unknown) ? input.unknown : [])
      .slice(0, MAX_UNKNOWN_ROWS)
      .map((item): UnknownRow | undefined => {
        if (!isObject(item)) return undefined;
        const target = readTarget(item.target);
        const reason = (UNKNOWN_REASONS as readonly unknown[]).includes(item.reason)
          ? (item.reason as UnknownReason)
          : undefined;
        return target && reason ? { target, reason } : undefined;
      })
      .filter((row): row is UnknownRow => row !== undefined);
    const unknownByReason = (Array.isArray(input.unknownByReason) ? input.unknownByReason : [])
      .slice(0, UNKNOWN_REASONS.length)
      .map((item) => {
        if (!isObject(item)) return undefined;
        const reason = (UNKNOWN_REASONS as readonly unknown[]).includes(item.reason)
          ? (item.reason as UnknownReason)
          : undefined;
        const n = count(item.count);
        return reason && n !== undefined ? { reason, count: n } : undefined;
      })
      .filter((item): item is { reason: UnknownReason; count: number } => item !== undefined);
    return {
      storyId,
      level: input.level,
      scanned,
      passing,
      exempt,
      onCanvas,
      offscreen,
      failing,
      failingCount,
      unknownCount,
      unknownByReason,
      unknown,
      truncated: input.truncated === true,
    };
  } catch {
    return undefined;
  }
}
