import type { ClassChanges, ClassPatch } from './protocol.ts';
import { clip } from './tokens.ts';

// Classes (roadmap M2). The preview finds the classes the page's stylesheets define, the inspector
// adds and removes them on an element, and the choice is stored in the element's override.

/** Limits. The preview builds the catalog within them and the manager checks them again */
// Radix Themes has 650 classes and 2,700 more that carry a breakpoint (`sm:rt-r-size-2`)
export const MAX_CLASSES = 6000;
export const MAX_EXAMPLES = 3;
/** A class with a variant prefix (`md:flex`) says the same thing as the one without it, so one example is enough */
const MAX_VARIANT_EXAMPLES = 1;
/** Names one compound holds: `:is()` copies the names of what it holds into the one around it, level after level */
const MAX_COMPOUND_NAMES = 64;
/** Names added or removed on one element (each list) */
export const MAX_CLASS_CHANGES = 50;
export const MAX_ELEMENT_CLASSES = 100;

/**
 * The characters of a class name: ASCII letters and digits and what design systems put between
 * them: `md:flex`, `w-1/2`, `p-0.5`, `!p-4`, `w-[10px]`, `@md:p-2`, `*:p-4`. No white space, quotes,
 * backslash, angle brackets or `&`, and nothing outside ASCII. Names are only ever given to
 * `classList` and written as string literals (never put into a selector or a style sheet), so this
 * is not what keeps them safe; it keeps the list readable and a name on one line of a prompt.
 */
const CLASS_NAME = /^[A-Za-z0-9_!#%*+,./:=@()[\]-]{1,80}$/;

/** A class name that can be added or removed. It is also what the stylesheet parser below accepts */
export const isClassName = (name: unknown): name is string =>
  typeof name === 'string' && CLASS_NAME.test(name) && /[A-Za-z0-9_]/.test(name);

const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function names(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  // Nothing beyond a few times the limit is ever kept, so do not spend time on it
  return [...new Set(input.slice(0, MAX_CLASS_CHANGES * 4).filter(isClassName))].sort(byName);
}

/**
 * The canonical form of an element's class changes: valid names only, sorted, no duplicates, a name
 * that is in both lists dropped from both (the two would cancel out), at most `MAX_CLASS_CHANGES`
 * each. Returns undefined when nothing is left.
 */
export function normalizeClasses(input: unknown): ClassChanges | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return undefined;
  const raw = input as { add?: unknown; remove?: unknown };
  const add = names(raw.add);
  const remove = names(raw.remove);
  const removed = new Set(remove);
  const both = new Set(add.filter((name) => removed.has(name)));
  const result: ClassChanges = {};
  const addList = add.filter((name) => !both.has(name)).slice(0, MAX_CLASS_CHANGES);
  const removeList = remove.filter((name) => !both.has(name)).slice(0, MAX_CLASS_CHANGES);
  if (addList.length > 0) result.add = addList;
  if (removeList.length > 0) result.remove = removeList;
  return addList.length + removeList.length > 0 ? result : undefined;
}

/**
 * The classes of an element as reported by the preview: strings of at most 80 characters, at most
 * 100 of them (a name the editor cannot change is still shown). Anything else is dropped
 */
export function cleanElementClasses(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const result: string[] = [];
  for (const name of input) {
    if (result.length >= MAX_ELEMENT_CLASSES) break;
    if (
      typeof name === 'string' &&
      name.length > 0 &&
      name.length <= 80 &&
      !result.includes(name)
    ) {
      result.push(name);
    }
  }
  return result;
}

/**
 * Applies one action to the class changes of an element: add, then remove, then forget. A name
 * that would go past `MAX_CLASS_CHANGES` in a list is ignored, so what is already there is kept
 * (cutting the sorted list would drop an earlier choice instead of the new one)
 */
export function applyClassPatch(
  current: ClassChanges | undefined,
  patch: ClassPatch,
): ClassChanges | undefined {
  const normalized = normalizeClasses(current);
  const add = new Set(normalized?.add);
  const remove = new Set(normalized?.remove);
  // A patch can arrive from the preview in any shape, so each list is checked to be one
  const list = (value: unknown): unknown[] =>
    Array.isArray(value) ? value.slice(0, MAX_CLASS_CHANGES * 4) : [];
  for (const name of list(patch?.add)) {
    if (!isClassName(name)) continue;
    remove.delete(name);
    if (add.size < MAX_CLASS_CHANGES) add.add(name);
  }
  for (const name of list(patch?.remove)) {
    if (!isClassName(name)) continue;
    add.delete(name);
    if (remove.size < MAX_CLASS_CHANGES) remove.add(name);
  }
  for (const name of list(patch?.forget)) {
    if (typeof name !== 'string') continue;
    add.delete(name);
    remove.delete(name);
  }
  return normalizeClasses({ add: [...add], remove: [...remove] });
}

// ---- What the stylesheets define ---------------------------------------------------------------

/**
 * How a class is used in the selectors that name it:
 * - `own`: it is the whole selector (`.btn`, `.btn.primary`, `button.btn::before`), so adding it
 *   to an element styles that element
 * - `container`: it is part of an ancestor or sibling condition (`.card .title`), so adding it to
 *   an element changes how that element's descendants look
 * - `dependent`: it styles an element only together with something else (`.btn:hover`,
 *   `.card .title` seen from `.title`), so adding it alone may change nothing
 */
export type ClassRole = 'own' | 'container' | 'dependent';

export interface ClassExample {
  selector: string;
  /** The declarations of the rule, as text. Never applied as a style by the panel */
  css: string;
  /** The at-rules around it (`@media (min-width: 600px)`) */
  context: string[];
}

export interface ClassEntry {
  name: string;
  roles: ClassRole[];
  examples: ClassExample[];
}

export interface ClassCatalog {
  classes: ClassEntry[];
  /** There were more classes than `MAX_CLASSES` */
  truncated: boolean;
  /** Stylesheets that could not be read (cross-origin) */
  unreadable: number;
  /** Class names the selectors use that cannot be used (a decoded name with a quote or a space, not ASCII, digit first) */
  skipped: number;
}

const ROLE_ORDER: ClassRole[] = ['own', 'container', 'dependent'];

/** Pseudo-classes whose argument is another selector that names the same element */
const TRANSPARENT = new Set(['is', 'where', 'matches', '-webkit-any', '-moz-any']);

interface Found {
  name: string;
  role: ClassRole;
}

interface Compound {
  names: string[];
  /** A pseudo-class (other than `:is()` and `:where()`), so the class is not alone */
  state: boolean;
  /** Anything at all was read into this compound (a tag, an id, an attribute) */
  seen: boolean;
}

const newCompound = (): Compound => ({ names: [], state: false, seen: false });

/** Adds a name once, up to `MAX_COMPOUND_NAMES` */
function addName(names: string[], name: string) {
  if (names.length < MAX_COMPOUND_NAMES && !names.includes(name)) names.push(name);
}

const MAX_SELECTOR_CHARS = 2000;

/**
 * The classes a selector list names, with how each is used. A small scanner rather than a regular
 * expression, because `.pdf` in `[href$=".pdf"]`, `.5` in `:nth-child(2.5n)` and `.md` in
 * `.md\:flex` are not classes. `:not()`, `:has()` and other pseudo-classes with an argument are
 * not looked into (a class under `:not` is one you do not want), except `:is()` and `:where()`,
 * whose classes count for the compound that holds them. `nested` is for a rule written inside
 * another one, whose selector is relative to its parent. Anything it cannot parse yields no class;
 * it never throws.
 */
export function classesInSelector(
  selectorText: string,
  nested = false,
): { found: Found[]; skipped: string[] } {
  const text = selectorText.slice(0, MAX_SELECTOR_CHARS);
  const skipped: string[] = [];

  /** One selector list from `start` up to an unmatched `)` or the end */
  const parse = (start: number): { complexes: Compound[][]; end: number } => {
    const complexes: Compound[][] = [];
    let complex: Compound[] = [];
    let compound = newCompound();
    const endCompound = () => {
      if (compound.seen) complex.push(compound);
      compound = newCompound();
    };
    const endComplex = () => {
      endCompound();
      if (complex.length > 0) complexes.push(complex);
      complex = [];
    };
    let i = start;
    while (i < text.length) {
      const char = text[i]!;
      if (char === ')') break;
      if (char === ',') {
        endComplex();
        i++;
      } else if (/[\s>+~]/.test(char)) {
        endCompound();
        while (i < text.length && /[\s>+~]/.test(text[i]!)) i++;
      } else if (char === '.') {
        const read = identifier(text, i + 1);
        compound.seen = true;
        if (!read.name) {
          // A lone dot (a decimal in a keyframe selector, for example)
        } else if (read.digitFirst || !isClassName(read.name)) skipped.push(read.name);
        else addName(compound.names, read.name);
        i = read.end;
      } else if (char === '[') {
        compound.seen = true;
        i = skipBracket(text, i);
      } else if (char === '"' || char === "'") {
        i = skipString(text, i);
      } else if (char === ':') {
        compound.seen = true;
        const pseudoElement = text[i + 1] === ':';
        const read = identifier(text, i + (pseudoElement ? 2 : 1));
        i = read.end;
        if (text[i] === '(') {
          if (!pseudoElement && TRANSPARENT.has(read.name.toLowerCase())) {
            const inner = parse(i + 1);
            for (const entry of inner.complexes.flat()) {
              for (const name of entry.names) addName(compound.names, name);
              if (entry.state) compound.state = true;
            }
            i = inner.end + 1;
          } else {
            if (!pseudoElement) compound.state = true;
            i = skipParens(text, i);
          }
        } else if (!pseudoElement) {
          compound.state = true;
        }
      } else if (char === '#') {
        compound.seen = true;
        i = identifier(text, i + 1).end;
      } else if (char === '(') {
        i = skipParens(text, i);
      } else if (char === '\\') {
        // An escaped character that starts a compound is part of a type selector (`\.foo` is the
        // element named ".foo"), so what follows is not a class. A backslash before a line break
        // reads nothing, so it must still move on
        compound.seen = true;
        i = Math.max(identifier(text, i).end, i + 1);
      } else {
        // A tag name, `&`, `*`, a namespace, a percentage in a keyframe selector, …
        compound.seen = true;
        i++;
      }
    }
    endComplex();
    return { complexes, end: i };
  };

  const found: Found[] = [];
  for (const complex of parse(0).complexes) {
    const subject = complex.length - 1;
    complex.forEach((entry, index) => {
      for (const name of entry.names) {
        const role: ClassRole =
          index !== subject
            ? 'container'
            : complex.length === 1 && !entry.state && !nested
              ? 'own'
              : 'dependent';
        found.push({ name, role });
      }
    });
  }
  return { found, skipped };
}

/**
 * An identifier after `.`, `:` or `#`, with its CSS escapes decoded: `sm\:flex` is `sm:flex` and
 * `\32 xl` is `2xl`. `digitFirst` is for a name that starts with an unescaped digit (`.5` in
 * `12.5%`), which is not an identifier at all
 */
function identifier(text: string, start: number) {
  let i = start;
  let name = '';
  while (i < text.length) {
    const char = text[i]!;
    if (char === '\\') {
      const hex = /^[0-9a-fA-F]{1,6}/.exec(text.slice(i + 1, i + 7))?.[0];
      if (hex) {
        const code = Number.parseInt(hex, 16);
        const valid = code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff);
        name += valid ? String.fromCodePoint(code) : '\ufffd';
        i += 1 + hex.length;
        // One white space after a hex escape belongs to it
        if (text[i] === '\r' && text[i + 1] === '\n') i += 2;
        else if (/[ \t\n\r\f]/.test(text[i] ?? '')) i++;
      } else if (i + 1 >= text.length) {
        name += '\ufffd';
        i++;
      } else if (text[i + 1] === '\n' || text[i + 1] === '\r' || text[i + 1] === '\f') {
        break; // A backslash before a line break is not an escape
      } else {
        name += text[i + 1];
        i += 2;
      }
    } else if (/[A-Za-z0-9_-]/.test(char) || char.charCodeAt(0) > 127) {
      name += char;
      i++;
    } else break;
  }
  return {
    name,
    digitFirst: /^-?[0-9]/.test(text.slice(start, start + 2)),
    end: Math.max(i, start),
  };
}

function skipString(text: string, start: number) {
  const quote = text[start];
  let i = start + 1;
  while (i < text.length && text[i] !== quote) i += text[i] === '\\' ? 2 : 1;
  return i + 1;
}

function skipBracket(text: string, start: number) {
  let i = start + 1;
  while (i < text.length && text[i] !== ']') {
    i = text[i] === '"' || text[i] === "'" ? skipString(text, i) : i + 1;
  }
  return i + 1;
}

function skipParens(text: string, start: number) {
  let depth = 0;
  let i = start;
  while (i < text.length) {
    const char = text[i]!;
    if (char === '"' || char === "'") {
      i = skipString(text, i);
      continue;
    }
    if (char === '\\') i++;
    else if (char === '(') depth++;
    else if (char === ')' && --depth === 0) return i + 1;
    i++;
  }
  return i;
}

/** Merges one finding into a catalog under construction. Returns false once the limit is reached */
export function addClass(
  entries: Map<string, ClassEntry>,
  found: Found,
  example: ClassExample,
): boolean {
  let entry = entries.get(found.name);
  if (!entry) {
    if (entries.size >= MAX_CLASSES) return false;
    entry = { name: found.name, roles: [], examples: [] };
    entries.set(found.name, entry);
  }
  if (!entry.roles.includes(found.role)) entry.roles.push(found.role);
  const room = found.name.includes(':') ? MAX_VARIANT_EXAMPLES : MAX_EXAMPLES;
  if (entry.examples.length < room) entry.examples.push(example);
  else if (found.role === 'own' && entry.examples.every((e) => e.selector !== example.selector)) {
    // An example of the class on its own is worth more than one that needs something around it
    const weaker = entry.examples.findIndex((e) => e.selector.includes(' '));
    if (weaker >= 0) entry.examples[weaker] = example;
  }
  return true;
}

/**
 * The groups of the picker: `btn` for `btn`, `btn-primary`, `btn--lg` and `btn__icon`; a name with
 * variants goes by them and its first word (`xs:rt` for `xs:rt-r-size-1`)
 */
export function classGroup(name: string) {
  const match = /^((?:[^:\s]+:)*[A-Za-z]+?)(?:[-_]|$)/.exec(name);
  return match?.[1] ?? name;
}

const sortedRoles = (roles: ClassRole[]) => ROLE_ORDER.filter((role) => roles.includes(role));

/** Re-checks a catalog that came over the channel, as `parseCatalog` does for tokens */
export function parseClassCatalog(input: unknown): ClassCatalog | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const raw = input as Record<string, unknown>;
  if (!Array.isArray(raw.classes)) return undefined;
  const classes: ClassEntry[] = [];
  const seen = new Set<string>();
  for (const item of raw.classes.slice(0, MAX_CLASSES)) {
    if (!item || typeof item !== 'object') continue;
    const { name, roles, examples } = item as Record<string, unknown>;
    if (!isClassName(name) || seen.has(name)) continue;
    seen.add(name);
    classes.push({
      name,
      roles: sortedRoles((Array.isArray(roles) ? roles : []) as ClassRole[]),
      examples: (Array.isArray(examples) ? examples : [])
        .slice(0, MAX_EXAMPLES)
        .filter((e): e is Record<string, unknown> => Boolean(e) && typeof e === 'object')
        .map((e) => ({
          selector: typeof e.selector === 'string' ? clip(e.selector, 120) : '',
          css: typeof e.css === 'string' ? clip(e.css, 200) : '',
          context: (Array.isArray(e.context) ? e.context : [])
            .slice(0, 12)
            .map((c) => (typeof c === 'string' ? clip(c, 100) : '')),
        })),
    });
  }
  const count = (value: unknown) =>
    typeof value === 'number' && value >= 0 ? Math.min(Math.floor(value), 1_000_000) : 0;
  return {
    classes,
    truncated: raw.truncated === true || raw.classes.length > MAX_CLASSES,
    unreadable: count(raw.unreadable),
    skipped: count(raw.skipped),
  };
}
