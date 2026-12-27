import { isClassName, MAX_CLASSES } from './classes.ts';
import { count, isObject, text } from './read.ts';
import { isTokenName, MAX_TOKENS } from './tokens.ts';

// Which classes and tokens of the page's stylesheets a screen uses, and which it does not (roadmap
// M8 `cssCoverage`). The preview reads the page and answers with two lists of names for each kind;
// the pure parts of that, and the check of what comes back over the channel, are here.
//
// One rule governs every choice: a name is listed as not used only when everything that could use
// it was read. A rule that could not be read or matched, a limit that was hit, a form that is not
// understood all end with the name counted as used or with the report saying it is incomplete,
// never with a name listed as unused because something was not looked at.

export const MAX_CLASS_NAMES = MAX_CLASSES;
export const MAX_TOKEN_NAMES = MAX_TOKENS;

/** The names of one kind that the page's stylesheets define, in the two lists */
export interface CoverageKind {
  /** Used by the screen as it is now */
  used: string[];
  /** Defined by a stylesheet and not used by the screen as it is now */
  unused: string[];
}

export interface CssCoverageReport {
  storyId: string;
  classes: CoverageKind;
  tokens: CoverageKind;
  /** Elements whose classes were read */
  elements: number;
  /** Style rules that read a token (`var()`) and were looked at */
  rules: number;
  /** Rules counted as in use because they could not be matched to the page (a selector the browser did not take, keyframes) */
  assumed: number;
  /** Style sheets that could not be read: from another origin, an `@import` or a `<link>` that is not there */
  unreadable: number;
  /** Elements with an open shadow root: the rules and elements inside it are not read */
  shadowRoots: number;
  /** Declarations whose text the browser did not keep (see `hasUnreadableText`), so what they read is not known */
  lost: number;
  /** Class names in selectors that cannot be listed (a quote, a space, not ASCII) */
  skipped: number;
  /** The class catalog stopped at its limit */
  classesTruncated: boolean;
  /** The token catalog stopped at its limit */
  tokensTruncated: boolean;
  /** The scan stopped at a limit of its own (time, elements, how deep the rules are nested), so some uses may not have been read */
  truncated: boolean;
}

/**
 * Whether every use was read. When it is not, a name in an `unused` list may be in use: the panel
 * says so instead of stating the list as a fact
 */
export const isComplete = (report: CssCoverageReport) =>
  report.unreadable === 0 &&
  report.shadowRoots === 0 &&
  report.lost === 0 &&
  !report.classesTruncated &&
  !report.tokensTruncated &&
  !report.truncated;

/** The whole numbers `used` of `total` as a percentage, rounded down (0 when there is nothing to count) */
export const coveragePercent = (used: number, total: number) =>
  total > 0 ? Math.floor((used * 100) / total) : 0;

const NAME_CHARS = /[A-Za-z0-9_-]/;
const HEX = /[0-9a-fA-F]/;
/** A name longer than this is not read as one */
const MAX_READ_NAME = 200;

/**
 * The name that starts at `start`, as the browser has it: letters, digits, `_`, `-`, anything
 * outside ASCII, and an escape for the rest (`--sp\.5` is `--sp.5`, `--\61 b` is `--ab`). It ends
 * at the first character that cannot be in a name
 */
function readName(input: string, start: number): { name: string; end: number } {
  let name = '';
  let i = start;
  while (i < input.length && name.length <= MAX_READ_NAME) {
    const char = input[i]!;
    if (NAME_CHARS.test(char) || char.charCodeAt(0) >= 0x80) {
      name += char;
      i++;
    } else if (char === '\\' && i + 1 < input.length && input[i + 1] !== '\n') {
      i++;
      if (HEX.test(input[i]!)) {
        let hex = '';
        while (i < input.length && hex.length < 6 && HEX.test(input[i]!)) hex += input[i++];
        // One white space after a hex escape ends it and is not part of the name
        if (i < input.length && /\s/.test(input[i]!)) i++;
        const code = parseInt(hex, 16);
        const invalid = code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff);
        name += invalid ? '\ufffd' : String.fromCodePoint(code);
      } else {
        name += input[i++];
      }
    } else break;
  }
  return { name, end: i };
}

/**
 * The custom properties that CSS reads, in the order they are written and once per reading: with
 * `var()` (a fallback's own `var()` is a reading too) and with `style()`, which asks about a
 * custom property inside `if()`. Function names are not case-sensitive, a comment may sit between
 * the parenthesis and the name, and a name may have escapes; a comment that is never closed runs
 * to the end. A `var()` in a string is counted: the answer errs towards "used". The names are
 * not looked up in a catalog here, so an alias that no catalog lists still leads on to what it
 * reads. Linear in the text
 */
export function referencedTokens(input: string): string[] {
  const found: string[] = [];
  const open = /(?:var|style)\(/gi;
  // Where the next `*/` is, asked once for all the comments that it closes: -2 is not asked yet
  // and -1 is that there is none, which holds for every comment after it too
  let closeAt = -2;
  for (let match = open.exec(input); match; match = open.exec(input)) {
    let at = match.index + match[0].length;
    for (;;) {
      while (at < input.length && /\s/.test(input[at]!)) at++;
      if (!input.startsWith('/*', at)) break;
      if (closeAt !== -1 && closeAt < at + 2) closeAt = input.indexOf('*/', at + 2);
      if (closeAt === -1) break;
      at = closeAt + 2;
    }
    if (!input.startsWith('--', at)) continue;
    const { name } = readName(input, at + 2);
    if (name.length > 0 && name.length <= MAX_READ_NAME) found.push(`--${name}`);
  }
  return found;
}

/** The custom properties that a condition names (`style(--theme: dark)` of a container query) */
export function conditionTokens(condition: string): string[] {
  const found: string[] = [];
  for (let at = condition.indexOf('--'); at >= 0; at = condition.indexOf('--', at + 2)) {
    const { name, end } = readName(condition, at + 2);
    if (name.length > 0 && name.length <= MAX_READ_NAME) found.push(`--${name}`);
    at = Math.max(at, end - 2);
  }
  return found;
}

/**
 * Whether a block of declarations has text that cannot be read for what it reads. `margin: var(--m)`
 * is kept as one text, but once one of its longhands is set in the same block (`margin-top: 0`)
 * the block is written back as `margin-right: ; margin-bottom: ; margin-left: ; margin-top: 0px;`
 * and what `--m` was is gone. A function whose name is written with an escape (`v\61r(--m)`) is
 * kept as written and is not found as `var(`. A name too long to be read is the third. A custom
 * property with no value (`--x: ;`) is none of them
 */
export const hasUnreadableText = (cssText: string) =>
  /(?:^|;)\s*(?!--)[A-Za-z-]+\s*:\s*(?:;|$)/.test(cssText) ||
  hasEscapedFunction(cssText) ||
  // A name longer than `readName` reads
  new RegExp(`--[A-Za-z0-9_-]{${MAX_READ_NAME}}`).test(cssText);

/** Moves past one escape; `at` is the backslash */
function skipEscape(text: string, at: number): number {
  let i = at + 1;
  if (i < text.length && HEX.test(text[i]!)) {
    for (let digits = 0; i < text.length && digits < 6 && HEX.test(text[i]!); digits++) i++;
    if (i < text.length && /\s/.test(text[i]!)) i++;
  } else if (i < text.length && text[i] !== '\n') i++;
  return i;
}

/**
 * Whether a function is written with an escape in its name (`v\61r(`), outside strings and
 * comments. Linear in the text
 */
function hasEscapedFunction(text: string): boolean {
  let i = 0;
  while (i < text.length) {
    const char = text[i]!;
    if (char === '"' || char === "'") {
      i++;
      while (i < text.length && text[i] !== char)
        i = text[i] === '\\' ? skipEscape(text, i) : i + 1;
      i++;
    } else if (char === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      if (end < 0) return false;
      i = end + 2;
    } else if (char === '\\') {
      i = skipEscape(text, i);
      while (i < text.length) {
        if (text[i] === '\\') i = skipEscape(text, i);
        else if (NAME_CHARS.test(text[i]!) || text.charCodeAt(i) >= 0x80) i++;
        else break;
      }
      if (text[i] === '(') return true;
    } else i++;
  }
  return false;
}

export interface BlockReferences {
  /** Read by a property that styles something */
  direct: string[];
  /** What the value of each custom property that reads another one reads: the aliases */
  edges: Array<[string, string[]]>;
}

/**
 * What one block of declarations reads. `cssText` is the whole block, which says what a shorthand
 * reads (the browser keeps `margin: var(--m)` as one text and gives its longhands no value), and
 * `customs` are the block's custom properties with their values, which say what each of them
 * reads. What the custom properties read is taken out of what the block reads altogether, and
 * what is left is read by the properties that style something. If the two do not add up (a
 * reading in the values that is not in the text), everything in the block counts as read by
 * a property that styles something: more is used, never less
 */
export function readBlock(
  cssText: string,
  customs: ReadonlyArray<readonly [name: string, value: string]>,
): BlockReferences {
  const all = new Map<string, number>();
  for (const name of referencedTokens(cssText)) all.set(name, (all.get(name) ?? 0) + 1);
  const edges: Array<[string, string[]]> = [];
  let adds = true;
  for (const [name, value] of customs) {
    const names = referencedTokens(value);
    if (names.length === 0) continue;
    edges.push([name, [...new Set(names)]]);
    for (const read of names) {
      const left = (all.get(read) ?? 0) - 1;
      if (left < 0) adds = false;
      all.set(read, left);
    }
  }
  if (!adds) return { direct: [...new Set(referencedTokens(cssText))], edges };
  return { direct: [...all].filter(([, times]) => times > 0).map(([name]) => name), edges };
}

/**
 * Every token that is read, directly or through the value of a token that is: `--a` read by a
 * property and `--a: var(--b)` make `--b` read. A loop ends where it started
 */
export function closeOver(
  direct: Iterable<string>,
  edges: ReadonlyMap<string, ReadonlySet<string>>,
): Set<string> {
  const used = new Set<string>();
  const queue = [...direct];
  while (queue.length > 0) {
    const name = queue.pop()!;
    if (used.has(name)) continue;
    used.add(name);
    for (const next of edges.get(name) ?? []) if (!used.has(next)) queue.push(next);
  }
  return used;
}

/** The family of a token: `--space-3` is `space`, `--color-primary` is `color` */
export function tokenGroup(name: string): string {
  const match = /^--([^-]+)/.exec(name);
  return match?.[1] ?? '(other)';
}

export interface CoverageGroup {
  name: string;
  used: string[];
  unused: string[];
}

/** The names in groups, the largest group first and then by name; names in a group by name */
export function groupNames(kind: CoverageKind, groupOf: (name: string) => string): CoverageGroup[] {
  const groups = new Map<string, CoverageGroup>();
  const add = (name: string, used: boolean) => {
    const key = groupOf(name);
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { name: key, used: [], unused: [] }));
    (used ? group.used : group.unused).push(name);
  };
  for (const name of kind.used) add(name, true);
  for (const name of kind.unused) add(name, false);
  const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const sorted = [...groups.values()];
  for (const group of sorted) {
    group.used.sort(byName);
    group.unused.sort(byName);
  }
  return sorted.sort(
    (a, b) =>
      b.used.length + b.unused.length - (a.used.length + a.unused.length) || byName(a.name, b.name),
  );
}

function readNames(
  input: unknown,
  valid: (name: string) => boolean,
  max: number,
  not: Set<string>,
) {
  const names: string[] = [];
  if (!Array.isArray(input)) return names;
  const seen = new Set<string>();
  for (const name of input) {
    if (names.length >= max) break;
    if (typeof name !== 'string' || !valid(name) || seen.has(name) || not.has(name)) continue;
    seen.add(name);
    names.push(name);
  }
  return names;
}

function readKind(
  input: unknown,
  valid: (name: string) => boolean,
  max: number,
): CoverageKind | undefined {
  if (!isObject(input)) return undefined;
  const used = readNames(input.used, valid, max, new Set());
  // A name in both lists is used
  const unused = readNames(input.unused, valid, max, new Set(used));
  return { used, unused };
}

/** Reads a report that came over the channel again, field by field. Undefined when it is not one */
export function parseCssCoverageReport(input: unknown): CssCoverageReport | undefined {
  if (!isObject(input)) return undefined;
  const storyId = text(input.storyId, 300);
  const classes = readKind(input.classes, isClassName, MAX_CLASS_NAMES);
  const tokens = readKind(input.tokens, isTokenName, MAX_TOKEN_NAMES);
  const elements = count(input.elements, 10_000_000);
  const rules = count(input.rules, 10_000_000);
  const assumed = count(input.assumed, 10_000_000);
  const unreadable = count(input.unreadable);
  const shadowRoots = count(input.shadowRoots, 10_000_000);
  const lost = count(input.lost, 10_000_000);
  const skipped = count(input.skipped, 10_000_000);
  if (!storyId || !classes || !tokens) return undefined;
  if (
    elements === undefined ||
    rules === undefined ||
    assumed === undefined ||
    unreadable === undefined ||
    shadowRoots === undefined ||
    lost === undefined ||
    skipped === undefined
  ) {
    return undefined;
  }
  return {
    storyId,
    classes,
    tokens,
    elements,
    rules,
    assumed,
    unreadable,
    shadowRoots,
    lost,
    skipped,
    classesTruncated: input.classesTruncated === true,
    tokensTruncated: input.tokensTruncated === true,
    truncated: input.truncated === true,
  };
}
