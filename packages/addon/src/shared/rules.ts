// Reading the selectors of the page's style rules, to ask "does this rule apply to something in the
// story?". A rule that styles `:hover` or `::before` has no element that matches it right now, so a
// check that only looked at what matches now would never see it. These helpers turn a selector
// into the one that matches the elements the rule is about. Pure text, no DOM.

/** A selector longer than this is not read */
export const MAX_SELECTOR = 2000;

/** States that come and go with the pointer, the keyboard or the address: the element is there without them */
const DYNAMIC = new Set([
  'hover',
  'focus',
  'focus-visible',
  'focus-within',
  'active',
  'visited',
  'link',
  'any-link',
  'target',
  'target-within',
  'user-valid',
  'user-invalid',
]);

/** The pseudo-elements that were written with one colon before the two-colon form existed */
const LEGACY_ELEMENTS = new Set(['before', 'after', 'first-line', 'first-letter']);

const DATE_INPUTS =
  'input:is([type="date" i], [type="time" i], [type="datetime-local" i], [type="month" i], [type="week" i])';

/**
 * The elements that a pseudo-element can only come from, for the ones that a reset style sheet writes
 * with nothing in front (`::file-selector-button { margin-inline-end: 4px }` is about a file input
 * and not about every element). Any other pseudo-element on its own is about any element. A Map,
 * since a name such as `constructor` is a valid pseudo-element name
 */
const ORIGINS = new Map<string, string>([
  ['file-selector-button', 'input[type="file" i]'],
  ['-webkit-file-upload-button', 'input[type="file" i]'],
  ['placeholder', ':is(input, textarea)'],
  ['-webkit-input-placeholder', ':is(input, textarea)'],
  ['-moz-placeholder', ':is(input, textarea)'],
  ['backdrop', ':is(dialog, [popover])'],
  ['-webkit-details-marker', 'summary'],
]);

/** The same for a family of names: the parts of a date field, a number field, a search field, a range, a color field, a progress bar and a meter */
const ORIGIN_FAMILIES: ReadonlyArray<readonly [RegExp, string]> = [
  [/^-webkit-(?:datetime-edit|date-and-time-value|calendar-picker-indicator)/, DATE_INPUTS],
  [/^-webkit-(?:inner|outer)-spin-button$/, 'input[type="number" i]'],
  [/^-webkit-search-/, 'input[type="search" i]'],
  [/^(?:-webkit-slider-|-moz-range-)/, 'input[type="range" i]'],
  [/^(?:-webkit|-moz)-color-swatch/, 'input[type="color" i]'],
  [/^(?:-webkit-progress-|-moz-progress-bar$)/, 'progress'],
  [/^(?:-webkit-meter-|-moz-meter-bar$)/, 'meter'],
];

const originOf = (name: string): string | undefined =>
  ORIGINS.get(name) ?? ORIGIN_FAMILIES.find(([pattern]) => pattern.test(name))?.[1];

const NAME = /^[A-Za-z][A-Za-z0-9_-]*|^-[A-Za-z][A-Za-z0-9_-]*/;

/**
 * The selector with its pseudo-elements and the dynamic states taken off, so that it matches the
 * elements that the rule is about: `.a:hover::before` becomes `.a`, `::before` alone becomes `*`
 * (and `::placeholder` alone the fields that have one, see `ORIGINS`).
 * Only what is at the top level is read: a state inside `:not()` (`:not(:hover)` is the plain
 * state of an element and matches now) or any other parentheses is left as it is, and so are
 * strings, attribute selectors and escapes (`.a\:hover` is a class). `:scope` becomes `:root`, which
 * is what it is in a style sheet. Undefined when the selector is too long. One pass over the text.
 */
export function matchableSelector(selector: string): string | undefined {
  if (selector.length > MAX_SELECTOR) return undefined;
  const n = selector.length;
  let out = '';
  let depth = 0;
  let i = 0;

  /** Whether what has been written ends where a compound selector would start */
  const atCompoundStart = () => /(^|[\s>+~,(])$/.test(out);

  const copyString = (quote: string) => {
    out += quote;
    i++;
    while (i < n && selector[i] !== quote) {
      if (selector[i] === '\\' && i + 1 < n) out += selector[i++]!;
      out += selector[i++]!;
    }
    if (i < n) out += selector[i++]!;
  };

  while (i < n) {
    const char = selector[i]!;
    if (char === '\\') {
      out += char;
      i++;
      if (i < n) out += selector[i++]!;
    } else if (char === '"' || char === "'") {
      copyString(char);
    } else if (char === '(') {
      depth++;
      out += char;
      i++;
    } else if (char === ')') {
      depth = Math.max(0, depth - 1);
      out += char;
      i++;
    } else if (
      char === ':' &&
      selector[i + 1] !== ':' &&
      NAME.exec(selector.slice(i + 1))?.[0].toLowerCase() === 'scope'
    ) {
      // In a style sheet `:scope` is the root of the document; in a query it would be the element
      // that was asked, which is not where the rule means
      out += ':root';
      i += 1 + 'scope'.length;
    } else if (char === ':' && depth === 0) {
      const element = selector[i + 1] === ':';
      const start = i + (element ? 2 : 1);
      const name = NAME.exec(selector.slice(start))?.[0];
      const lower = name?.toLowerCase();
      const drop =
        lower !== undefined && (element || DYNAMIC.has(lower) || LEGACY_ELEMENTS.has(lower));
      if (!drop || name === undefined) {
        out += char;
        i++;
        continue;
      }
      i = start + name.length;
      // A pseudo-element can take arguments (`::part(x)`, `::slotted(.a)`): they go with it
      if (selector[i] === '(') i = skipParentheses(selector, i);
      if (atCompoundStart())
        out += (element && lower !== undefined ? originOf(lower) : undefined) ?? '*';
    } else {
      out += char;
      i++;
    }
  }
  return out;
}

/** The index just after the parenthesis that closes the one at `from` (strings and escapes are skipped) */
function skipParentheses(text: string, from: number): number {
  let depth = 0;
  let i = from;
  while (i < text.length) {
    const char = text[i]!;
    if (char === '\\') i += 2;
    else if (char === '"' || char === "'") {
      i++;
      while (i < text.length && text[i] !== char) i += text[i] === '\\' ? 2 : 1;
      i++;
    } else {
      if (char === '(') depth++;
      if (char === ')' && --depth === 0) return i + 1;
      i++;
    }
  }
  return text.length;
}

/**
 * The selector of a nested rule written out in full: `&` stands for the parent, and a part with no
 * `&` is a descendant of it (`.a { .b {} }` is `.a .b`), each part of a list on its own. The
 * parent is wrapped in `:is()`, which has the specificity of its most specific argument, as
 * nesting does. Every `&` is replaced except one in a string or an escape (`[href*="a&b"]`, `.b\&c`).
 */
export function nestSelector(parent: string, child: string): string {
  const wrapped = `:is(${parent})`;
  return splitList(child)
    .map((part) => {
      const replaced = replaceAmpersand(part, wrapped);
      return replaced === undefined ? `${wrapped} ${part.trim()}` : replaced.trim();
    })
    .join(', ');
}

/**
 * The selector that matches the elements a nested rule is about, from the selectors of the rules
 * it is written in, outermost first (the rule's own is the last). A state or a pseudo-element of an
 * outer rule is taken off before the rule is nested in it: `.a:hover { .b {} }` is about the `.b`
 * inside an `.a`, whether or not the pointer is over it, and as `:is(.a:hover) .b` it would match
 * only then. Undefined when the selector, at any step, is too long to be read
 */
export function matchableNested(selectors: readonly string[]): string | undefined {
  let selector = selectors[0] ?? '';
  for (let i = 1; i < selectors.length; i++) {
    const outer = matchableSelector(selector);
    const child = selectors[i]!;
    if (outer === undefined || child.length > MAX_SELECTOR) return undefined;
    selector = nestSelector(outer, child);
    if (selector.length > MAX_SELECTOR) return undefined;
  }
  return matchableSelector(selector);
}

/**
 * Whether a selector names a state that comes and goes (`:hover`, `:focus-visible`…) anywhere, also
 * inside `:is()` or `:not()`, where `matchableSelector` leaves it. A rule with one may apply
 * when the state is there and not now. A name in an escape (`.a\:hover`) counts too: the answer
 * errs towards "may apply"
 */
export function mentionsState(selector: string): boolean {
  for (const match of selector.matchAll(/:([A-Za-z-]+)/g)) {
    if (DYNAMIC.has(match[1]!.toLowerCase())) return true;
  }
  return false;
}

/** The parts of a selector list, split at the commas that are not inside parentheses, strings or brackets */
function splitList(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  let i = 0;
  while (i < text.length) {
    const char = text[i]!;
    if (char === '\\') i += 2;
    else if (char === '"' || char === "'") i = skipQuote(text, i);
    else {
      if (char === '(') depth++;
      else if (char === ')') depth = Math.max(0, depth - 1);
      else if (char === ',' && depth === 0) {
        parts.push(text.slice(start, i));
        start = i + 1;
      }
      i++;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

/** `part` with each top-level `&` replaced, or undefined when it has none */
function replaceAmpersand(part: string, replacement: string): string | undefined {
  let out = '';
  let found = false;
  let i = 0;
  const n = part.length;
  while (i < n) {
    const char = part[i]!;
    if (char === '\\') {
      out += char + (part[i + 1] ?? '');
      i += 2;
    } else if (char === '"' || char === "'") {
      const end = skipQuote(part, i);
      out += part.slice(i, end);
      i = end;
    } else if (char === '&') {
      out += replacement;
      found = true;
      i++;
    } else {
      out += char;
      i++;
    }
  }
  return found ? out : undefined;
}

function skipQuote(text: string, from: number): number {
  const quote = text[from]!;
  let i = from + 1;
  while (i < text.length && text[i] !== quote) i += text[i] === '\\' ? 2 : 1;
  return Math.min(text.length, i + 1);
}
