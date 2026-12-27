// Token lint (feature `tokenLint`): which values of a screen are written as a design token and which
// are written out, and which of the written-out ones are the very value of a token.
//
// The question is about what was *written*, so it is answered from the declarations of the style
// rules that apply to the story and of the elements' `style` attributes, not from computed styles
// (a computed style is the same whether it came from `var(--space-4)` or from `16px`). The
// numbers here are pure; reading the page is `preview/tokenlint.ts`.
//
// What is counted: a *declaration*, as written (`padding: 4px 8px` is one, however many sides it
// sets). It uses tokens when it holds a `var()`, and is written out when it holds no `var()` and
// at least one value that a token could have. Values that no token would stand for are not
// counted either way: 0, `auto`, keywords, percentages and anything relative to the element's own
// font (`em`), `calc()`, and the properties of size and position.

import { count, isObject, readTarget, type Target, text } from './read.ts';
import { isTokenName } from './tokens.ts';

export const LINT_TYPES = ['color', 'length', 'shadow', 'font', 'duration'] as const;
export type LintType = (typeof LINT_TYPES)[number];

export const isLintType = (value: unknown): value is LintType =>
  typeof value === 'string' && (LINT_TYPES as readonly string[]).includes(value);

const sides = (before: string, after = '') =>
  ['top', 'right', 'bottom', 'left'].map((side) => `${before}-${side}${after}`);
const logical = (before: string, after = '') =>
  ['block-start', 'block-end', 'inline-start', 'inline-end'].map(
    (side) => `${before}-${side}${after}`,
  );

/** The longhand properties that a design token can stand for, and what kind of value each takes */
const TABLE: Record<LintType, readonly string[]> = {
  color: [
    'color',
    'background-color',
    ...sides('border', '-color'),
    ...logical('border', '-color'),
    'outline-color',
    'text-decoration-color',
    'caret-color',
    'accent-color',
    'column-rule-color',
    'fill',
    'stroke',
  ],
  length: [
    ...sides('margin'),
    ...logical('margin'),
    ...sides('padding'),
    ...logical('padding'),
    'row-gap',
    'column-gap',
    ...sides('border', '-width'),
    'border-top-left-radius',
    'border-top-right-radius',
    'border-bottom-right-radius',
    'border-bottom-left-radius',
    'border-start-start-radius',
    'border-start-end-radius',
    'border-end-start-radius',
    'border-end-end-radius',
    'font-size',
    'letter-spacing',
    'outline-width',
  ],
  shadow: ['box-shadow', 'text-shadow'],
  font: ['font-family'],
  duration: ['transition-duration', 'transition-delay', 'animation-duration', 'animation-delay'],
};

const PROPERTY_TYPE = new Map<string, LintType>(
  LINT_TYPES.flatMap((type) => TABLE[type].map((property) => [property, type] as const)),
);

/** The kind of value a property takes, or undefined when no token stands for it (`width`, `display`, …) */
export const lintTypeOf = (property: unknown): LintType | undefined =>
  typeof property === 'string' ? PROPERTY_TYPE.get(property) : undefined;

/**
 * The property that a value is run through to get its computed form. Two spellings of one value
 * (`#1C7ED6` and `rgb(28 126 214)`, `1rem` and `16px`, `200ms` and `.2s`) have the same computed
 * form, and nothing here has to parse a color or a unit
 */
export const PROXY_PROPERTY: Record<LintType, string> = {
  color: 'color',
  length: 'margin-left',
  shadow: 'box-shadow',
  font: 'font-family',
  duration: 'transition-duration',
};

export const MAX_TOKENS_PER_VALUE = 4;
export const MAX_PROPERTIES = 4;
export const MAX_EXAMPLES = 3;
export const MAX_FINDINGS = 60;
/** Distinct values followed at once: a page with thousands of different raw colors is not tracked past this */
const MAX_TRACKED = 400;
/** What is read of one block of declarations (a rule or an element's `style`) */
const MAX_BLOCK_TEXT = 20_000;
const MAX_BLOCK_DECLARATIONS = 400;

// ---- Declarations ----------------------------------------------------------------------------------

export interface Declaration {
  name: string;
  /** The value, without `!important` */
  value: string;
  important: boolean;
}

/**
 * The declarations of `cssText` (the browser's own serialization of a rule's or an element's
 * style, so `name: value;` with the comments and the odd spacing gone). Split at the semicolons
 * that are not inside a string, parentheses or brackets; one that is cut short by the limit is
 * dropped
 */
export function splitDeclarations(cssText: string): Declaration[] {
  const source = cssText.length > MAX_BLOCK_TEXT ? cssText.slice(0, MAX_BLOCK_TEXT) : cssText;
  const out: Declaration[] = [];
  let depth = 0;
  let start = 0;
  let i = 0;
  const push = (end: number) => {
    const piece = source.slice(start, end);
    start = end + 1;
    const colon = piece.indexOf(':');
    if (colon <= 0) return;
    const name = piece.slice(0, colon).trim();
    let value = piece.slice(colon + 1).trim();
    if (!name || !value || /\s/.test(name)) return;
    // Looked for from the last `!`, not with a pattern that backtracks over a long run of spaces
    const bang = value.lastIndexOf('!');
    const important =
      bang >= 0 &&
      value
        .slice(bang + 1)
        .trim()
        .toLowerCase() === 'important';
    if (important) value = value.slice(0, bang).trim();
    out.push({ name, value, important });
  };
  while (i < source.length && out.length < MAX_BLOCK_DECLARATIONS) {
    const char = source[i]!;
    if (char === '\\') i += 2;
    else if (char === '"' || char === "'") {
      i++;
      while (i < source.length && source[i] !== char) i += source[i] === '\\' ? 2 : 1;
      i++;
    } else {
      if (char === '(' || char === '[' || char === '{') depth++;
      else if (char === ')' || char === ']' || char === '}') depth = Math.max(0, depth - 1);
      else if (char === ';' && depth === 0) push(i);
      i++;
    }
  }
  // The last declaration has no semicolon in an element's `style` attribute
  if (
    start < source.length &&
    cssText.length <= MAX_BLOCK_TEXT &&
    out.length < MAX_BLOCK_DECLARATIONS
  ) {
    push(source.length);
  }
  return out;
}

/** Whether a value holds a `var()`: it is written with a token (or at least with a custom property) */
export const usesToken = (value: string) => /\bvar\(/i.test(value);

// ---- Which values count ----------------------------------------------------------------------------

const CSS_WIDE = /^(?:inherit|initial|unset|revert|revert-layer)$/i;

/** Colors that the system or the page's `color-scheme` decides: they are not a value that a token has */
const SYSTEM_COLORS = new Set([
  'canvas',
  'canvastext',
  'linktext',
  'visitedtext',
  'activetext',
  'buttonface',
  'buttontext',
  'buttonborder',
  'field',
  'fieldtext',
  'highlight',
  'highlighttext',
  'selecteditem',
  'selecteditemtext',
  'mark',
  'marktext',
  'graytext',
  'accentcolor',
  'accentcolortext',
  'window',
  'windowtext',
  'background',
  'menu',
  'menutext',
  'infobackground',
  'infotext',
  'threedface',
]);

/** A color that depends on where it is used: it computes to something else on another element */
const COLOR_CONTEXT = /currentcolor|light-dark\(|\benv\(|\battr\(|\bfrom\b|\bvar\(/i;
/** A shadow's lengths relative to the element's font: `0 0 0.5em` is not the same everywhere */
const SHADOW_CONTEXT = new RegExp(
  `${COLOR_CONTEXT.source}|[\\d.](?:em|ex|ch|cap|ic|lh|rlh)(?![a-z])`,
  'i',
);
/** One absolute length: the units that mean the same on every element of the page */
const LENGTH = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:px|rem|pt|pc|cm|mm|in|q|vw|vh|vmin|vmax)$/i;
const DURATION = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:ms|s)$/i;

export type RawKind = 'ignore' | 'raw' | 'context';

/**
 * What a written-out value is. `ignore`: no token stands for it (0, a keyword, a relative length),
 * so it is not counted. `context`: it is a value a token could have but it depends on where it is
 * used, so it is counted as written out and never compared. `raw`: counted and compared
 */
export function judgeRaw(type: LintType, input: string): RawKind {
  const value = input.trim();
  if (!value || value.length > 300 || CSS_WIDE.test(value)) return 'ignore';
  switch (type) {
    case 'color':
      if (/^(?:transparent|currentcolor|none)$/i.test(value)) return 'ignore';
      if (SYSTEM_COLORS.has(value.toLowerCase())) return 'ignore';
      return COLOR_CONTEXT.test(value) ? 'context' : 'raw';
    case 'length':
      return LENGTH.test(value) && Number.parseFloat(value) !== 0 ? 'raw' : 'ignore';
    case 'shadow':
      if (/^none$/i.test(value)) return 'ignore';
      return SHADOW_CONTEXT.test(value) ? 'context' : 'raw';
    case 'font':
      return 'raw';
    case 'duration':
      return DURATION.test(value) && Number.parseFloat(value) !== 0 ? 'raw' : 'ignore';
  }
}

const MATH = /^(?:calc|min|max|clamp)\(/i;
/** A unit or a function whose result depends on the element it is used on */
const RELATIVE = /[\d.](?:em|ex|ch|cap|ic|lh|rlh|%)(?![a-z])|\b(?:var|env|attr)\(/i;

/**
 * What a token's value is. The same as `judgeRaw`, except that a length written as a sum of
 * absolute lengths is a value (a design system writes its scale as `calc(4px * 4)`, and the
 * browser knows it as `16px`), unless it is relative to the element it is used on
 */
export function judgeToken(type: LintType, input: string): RawKind {
  const value = input.trim();
  if (type === 'length' && value.length <= 300 && MATH.test(value)) {
    return RELATIVE.test(value) ? 'context' : 'raw';
  }
  return judgeRaw(type, value);
}

/** The tokens of a page, by what kind of value they hold and the computed form of that value */
export type TokenIndex = ReadonlyMap<LintType, ReadonlyMap<string, readonly string[]>>;

export interface Longhand {
  property: string;
  value: string;
}

export interface LintMatch {
  type: LintType;
  /** The longhand that holds the value */
  property: string;
  /** The value's computed form */
  value: string;
  tokens: string[];
}

export type DeclarationVerdict =
  { kind: 'skip' } | { kind: 'token' } | { kind: 'raw'; matches: LintMatch[] };

/**
 * What one declaration is. `value` is the declaration as written and `longhands` is what the
 * browser expanded it to (a shorthand with a `var()` in it expands to longhands with no value,
 * which is enough to know that it sets something a token could stand for). `normalize` gives a
 * value's computed form, or undefined when the property does not take it. A declaration with no
 * property of the table, or with no value that a token could have, is `skip`
 */
export function judgeDeclaration(
  value: string,
  longhands: readonly Longhand[],
  normalize: (type: LintType, value: string) => string | undefined,
  index: TokenIndex,
): DeclarationVerdict {
  const lint = longhands.filter((longhand) => lintTypeOf(longhand.property) !== undefined);
  if (lint.length === 0) return { kind: 'skip' };
  if (usesToken(value)) return { kind: 'token' };

  const seen = new Set<string>();
  const matches: LintMatch[] = [];
  let raw = false;
  for (const longhand of lint) {
    const type = lintTypeOf(longhand.property)!;
    // A list of durations (`transition: color .2s, opacity .3s`) is read one by one
    const items = type === 'duration' ? longhand.value.split(',') : [longhand.value];
    for (const item of items) {
      const kind = judgeRaw(type, item);
      if (kind === 'ignore') continue;
      if (kind === 'context') {
        raw = true;
        continue;
      }
      const normalized = normalize(type, item.trim());
      if (normalized === undefined) continue;
      raw = true;
      const key = `${type}\0${normalized}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const tokens = index.get(type)?.get(normalized);
      if (tokens && tokens.length > 0) {
        matches.push({
          type,
          property: longhand.property,
          value: normalized,
          tokens: tokens.slice(0, MAX_TOKENS_PER_VALUE),
        });
      }
    }
  }
  return raw ? { kind: 'raw', matches } : { kind: 'skip' };
}

// ---- The report ------------------------------------------------------------------------------------

/** Where a declaration was written */
export const GROUPS = ['sheets', 'inline', 'edits'] as const;
export type Group = (typeof GROUPS)[number];

export interface Coverage {
  /** Declarations that use a token */
  tokens: number;
  /** Declarations written out */
  raw: number;
}

export interface TokenLintFinding {
  type: LintType;
  /** The value's computed form */
  value: string;
  /** Tokens that hold the same value, the first few */
  tokens: string[];
  /** The longhands it was written in, the first few */
  properties: string[];
  /** Declarations that have the value */
  count: number;
  /** Of those, the ones written in this tool's own edits */
  edits: number;
  /** Elements that have a declaration with the value */
  examples: Target[];
}

export interface TokenLintReport {
  storyId: string;
  sheets: Coverage;
  inline: Coverage;
  edits: Coverage;
  findings: TokenLintFinding[];
  /** All the values that equal a token, of which `findings` lists the first `MAX_FINDINGS` */
  findingCount: number;
  /** Style rules that apply to something in the story */
  rules: number;
  /** Rules that could not be judged: inside `@container` or `@scope`, or with a selector the browser would not take */
  notEvaluated: number;
  /** Tokens that were compared */
  tokens: number;
  /** Tokens left out because their value depends on where it is used, or the browser would not take it */
  tokensSkipped: number;
  /** Style sheets the browser would not let the page read (from another origin, without CORS): none of their rules is in any number */
  unreadable: number;
  /** The scan stopped at its limit of time, of rules, of elements or of tokens */
  truncated: boolean;
}

interface Tracked<E> {
  type: LintType;
  value: string;
  tokens: string[];
  properties: string[];
  count: number;
  edits: number;
  examples: E[];
}

/** Collects the verdicts of a scan. `E` is whatever stands for an element (the preview gives the element itself) */
export function createTally<E>() {
  const coverage: Record<Group, Coverage> = {
    sheets: { tokens: 0, raw: 0 },
    inline: { tokens: 0, raw: 0 },
    edits: { tokens: 0, raw: 0 },
  };
  const found = new Map<string, Tracked<E>>();
  let dropped = false;

  return {
    coverage,
    add(group: Group, verdict: DeclarationVerdict, element: E) {
      if (verdict.kind === 'skip') return;
      if (verdict.kind === 'token') {
        coverage[group].tokens++;
        return;
      }
      coverage[group].raw++;
      for (const match of verdict.matches) {
        const key = `${match.type}\0${match.value}`;
        let tracked = found.get(key);
        if (!tracked) {
          if (found.size >= MAX_TRACKED) {
            dropped = true;
            continue;
          }
          tracked = {
            type: match.type,
            value: match.value,
            tokens: [],
            properties: [],
            count: 0,
            edits: 0,
            examples: [],
          };
          found.set(key, tracked);
        }
        tracked.count++;
        if (group === 'edits') tracked.edits++;
        for (const name of match.tokens) {
          if (tracked.tokens.length < MAX_TOKENS_PER_VALUE && !tracked.tokens.includes(name)) {
            tracked.tokens.push(name);
          }
        }
        if (
          tracked.properties.length < MAX_PROPERTIES &&
          !tracked.properties.includes(match.property)
        ) {
          tracked.properties.push(match.property);
        }
        if (tracked.examples.length < MAX_EXAMPLES && !tracked.examples.includes(element)) {
          tracked.examples.push(element);
        }
      }
    },
    /** The findings, most used first, with each element turned into what the panel is given */
    finish(toTarget: (element: E) => Target | undefined) {
      const all = [...found.values()].sort(
        (a, b) => b.count - a.count || (a.value < b.value ? -1 : a.value > b.value ? 1 : 0),
      );
      const findings: TokenLintFinding[] = all.slice(0, MAX_FINDINGS).map((item) => ({
        ...item,
        examples: item.examples.flatMap((element) => {
          const target = toTarget(element);
          return target ? [target] : [];
        }),
      }));
      return { findings, findingCount: all.length, dropped };
    },
  };
}

/** The share of declarations that use a token, as a whole percent (the one that is written out is never rounded up to the full), or undefined when nothing was counted */
export function coveragePercent({ tokens, raw }: Coverage): number | undefined {
  const total = tokens + raw;
  if (total === 0) return undefined;
  // Multiplied first: 29 / 100 * 100 is 28.999999999999996, which would show as 28%
  return Math.floor((tokens * 100) / total);
}

// ---- Reading what the preview says: the page's code can send anything ---------------------------------

/**
 * A color that may be shown as a swatch: a hex color, a name, or one of the color functions with
 * only numbers inside. Nothing else (no `url()`, `var()`, `image()`), so that a swatch can never
 * make the manager fetch or look up anything
 */
const SWATCH =
  /^(?:#[0-9a-f]{3,8}|(?:rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color)\([\d\s.,%/+\-a-z]*\)|[a-z]+)$/i;
export const isSwatchColor = (value: string) => value.length <= 100 && SWATCH.test(value);

const readCoverage = (input: unknown): Coverage | undefined => {
  if (!isObject(input)) return undefined;
  const tokens = count(input.tokens);
  const raw = count(input.raw);
  return tokens === undefined || raw === undefined ? undefined : { tokens, raw };
};

function readFinding(input: unknown): TokenLintFinding | undefined {
  if (!isObject(input)) return undefined;
  const { type } = input;
  const declarations = count(input.count);
  const edits = count(input.edits);
  if (!isLintType(type) || declarations === undefined || edits === undefined) return undefined;
  if (edits > declarations) return undefined;
  const value = text(input.value, 120);
  if (!value) return undefined;
  const tokens = (Array.isArray(input.tokens) ? input.tokens : [])
    .slice(0, MAX_TOKENS_PER_VALUE)
    .filter((name): name is string => typeof name === 'string' && isTokenName(name));
  if (tokens.length === 0) return undefined;
  const properties = (Array.isArray(input.properties) ? input.properties : [])
    .slice(0, MAX_PROPERTIES)
    .filter((name): name is string => lintTypeOf(name) !== undefined);
  const examples = (Array.isArray(input.examples) ? input.examples : [])
    .slice(0, MAX_EXAMPLES)
    .map(readTarget)
    .filter((target): target is Target => target !== undefined);
  return { type, value, tokens, properties, count: declarations, edits, examples };
}

/** Rebuilds a report field by field. A report that is not the right shape is undefined */
export function parseTokenLintReport(input: unknown): TokenLintReport | undefined {
  if (!isObject(input)) return undefined;
  const storyId = text(input.storyId, 300);
  const sheets = readCoverage(input.sheets);
  const inline = readCoverage(input.inline);
  const edits = readCoverage(input.edits);
  const findingCount = count(input.findingCount);
  const rules = count(input.rules);
  const notEvaluated = count(input.notEvaluated);
  const tokens = count(input.tokens);
  const tokensSkipped = count(input.tokensSkipped);
  const unreadable = count(input.unreadable);
  if (!storyId || !sheets || !inline || !edits) return undefined;
  if (
    findingCount === undefined ||
    rules === undefined ||
    notEvaluated === undefined ||
    tokens === undefined ||
    tokensSkipped === undefined ||
    unreadable === undefined
  ) {
    return undefined;
  }
  const findings = (Array.isArray(input.findings) ? input.findings : [])
    .slice(0, MAX_FINDINGS)
    .map(readFinding)
    .filter((item): item is TokenLintFinding => item !== undefined);
  return {
    storyId,
    sheets,
    inline,
    edits,
    findings,
    findingCount: Math.max(findingCount, findings.length),
    rules,
    notEvaluated,
    tokens,
    tokensSkipped,
    unreadable,
    truncated: input.truncated === true,
  };
}
