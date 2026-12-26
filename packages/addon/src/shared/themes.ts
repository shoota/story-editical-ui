// The themes a page's style sheets define (feature `themeMatrix`): an attribute value
// (`[data-theme="dark"]`) or a class (`.dark`) that a rule sets color-scheme or a set of custom
// properties under. The preview finds them; the manager reads the answer again with the same
// rules, because anything in the page can send it, and then writes the names into a frame's DOM.
// A name is therefore held to a short alphabet: it is never used as selector, style or address.

/** Themes listed */
export const MAX_THEMES = 24;
/** Frames at once, the page's own look among them */
export const MAX_CELLS = 8;

export type ThemeKind = 'attribute' | 'class';

export interface Theme {
  kind: ThemeKind;
  /** The attribute (`data-theme`); for a class, the word `class` */
  name: string;
  /** The value of the attribute, or the class */
  value: string;
  /** How many rules of the style sheets are set under it */
  count: number;
}

const VALUE = /^[A-Za-z0-9_-]{1,40}$/;
const CLASS_VALUE = /^[A-Za-z_][A-Za-z0-9_-]{0,40}$/;
const ATTRIBUTE = /^data-[a-z][a-z0-9-]{0,40}$/;
// An attribute that picks a look, not any `data-*`: Radix's `data-state` or `data-accent-color` are not themes
const THEMEY_ATTRIBUTE = /theme|mode|scheme|appearance/;
// A class that names a look: `dark`, `light`, `theme-x`, `x-theme`, `dark-mode`, `dark-x`, `x-dark`
const THEMEY_CLASS =
  /^(?:dark|light)$|(?:^|[-_])(?:theme|mode|scheme)(?:$|[-_])|^(?:dark|light)[-_]|[-_](?:dark|light)$/i;

export const isThemeAttribute = (name: string) =>
  ATTRIBUTE.test(name) && THEMEY_ATTRIBUTE.test(name);
export const isThemeClass = (value: string) => CLASS_VALUE.test(value) && THEMEY_CLASS.test(value);

export interface ThemeName {
  kind: ThemeKind;
  name: string;
  value: string;
}

// `[data-theme="dark"]`, with `html`, `body` or `:root` before it and nothing else
const ATTRIBUTE_SELECTOR =
  /^(?:html|body|:root)?\[(data-[a-z][a-z0-9-]*)=(?:"([^"\\]*)"|'([^'\\]*)'|([A-Za-z0-9_-]+))\]$/;
// `.dark`, with `html`, `body` or `:root` before it and nothing else
const CLASS_SELECTOR = /^(?:html|body|:root)?\.([A-Za-z_][A-Za-z0-9_-]*)$/;

/** The parts of a selector list, split at the commas that are not inside brackets, parentheses or quotes */
function splitList(selector: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = '';
  let from = 0;
  for (let i = 0; i < selector.length; i++) {
    const char = selector[i];
    if (quote) {
      if (char === '\\') i++;
      else if (char === quote) quote = '';
    } else if (char === '"' || char === "'") quote = char;
    else if (char === '(' || char === '[') depth++;
    else if (char === ')' || char === ']') depth = Math.max(0, depth - 1);
    else if (char === ',' && depth === 0) {
      parts.push(selector.slice(from, i));
      from = i + 1;
      if (parts.length >= 20) return parts;
    }
  }
  parts.push(selector.slice(from));
  return parts;
}

/**
 * The themes a rule's selector names, in the order written. Only a lone class or a lone
 * attribute equal to a value is one (a name inside `:not()`, `:is()`, after a combinator or in a
 * longer compound is not looked at), and the name has to look like a theme's
 */
export function themesInSelector(selector: unknown): ThemeName[] {
  if (typeof selector !== 'string' || selector.length > 600) return [];
  const out: ThemeName[] = [];
  for (const part of splitList(selector)) {
    const text = part.trim();
    const attribute = ATTRIBUTE_SELECTOR.exec(text);
    if (attribute) {
      const [, name = '', a, b, c] = attribute;
      const value = a ?? b ?? c ?? '';
      if (isThemeAttribute(name) && VALUE.test(value)) out.push({ kind: 'attribute', name, value });
      continue;
    }
    const klass = CLASS_SELECTOR.exec(text)?.[1];
    if (klass !== undefined && isThemeClass(klass))
      out.push({ kind: 'class', name: 'class', value: klass });
  }
  return out;
}

/**
 * Which themes replace one another on a page. Values of one attribute do. Classes do when they have
 * the same shape: `dark` and `light`; `theme-paper` and `theme-ink`; `dark-theme` and
 * `light-theme`. A page that holds `light` on one element and `theme-paper` on another (a color
 * scheme and a brand) holds two themes, not one: giving it `dark` leaves `theme-paper` alone
 */
export function familyOf(theme: ThemeName): string {
  if (theme.kind === 'attribute') return `attribute:${theme.name}`;
  const shape = theme.value
    .toLowerCase()
    .split(/[-_]/)
    .map((word) =>
      word === 'dark' || word === 'light'
        ? 'dk'
        : word === 'theme' || word === 'mode' || word === 'scheme'
          ? word
          : '*',
    )
    .join('-')
    .replace(/(?:\*-)+\*/g, '*');
  return `class:${shape}`;
}

export const themeKey = (theme: ThemeName) =>
  `${theme.kind}\u0000${theme.name}\u0000${theme.value}`;

/** How a theme is written for a person to read */
export const describeTheme = (theme: ThemeName) =>
  theme.kind === 'class' ? `.${theme.value}` : `[${theme.name}="${theme.value}"]`;

/** The most used themes, at most `MAX_THEMES`, in a steady order */
export function finishThemes(found: Iterable<Theme>): Theme[] {
  return [...found]
    .sort((a, b) => b.count - a.count || themeKey(a).localeCompare(themeKey(b)))
    .slice(0, MAX_THEMES)
    .sort((a, b) => a.kind.localeCompare(b.kind) || themeKey(a).localeCompare(themeKey(b)));
}

const count = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 1_000_000
    ? value
    : undefined;

/**
 * Reads what the preview said the themes are. A list that is not one is `undefined`; an entry
 * that is not an entry (a kind that is not ours, a name or value outside the alphabet, a name
 * that does not look like a theme's, a count that is not a count) is left out, the others stay.
 * At most `MAX_THEMES`, none twice, only the four fields
 */
export function parseThemes(input: unknown): Theme[] | undefined {
  if (!Array.isArray(input)) return undefined;
  const out: Theme[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < Math.min(input.length, MAX_THEMES * 2); i++) {
    const item: unknown = input[i];
    if (typeof item !== 'object' || item === null) continue;
    const { kind, name, value, count: rules } = item as Record<string, unknown>;
    if (typeof value !== 'string' || typeof name !== 'string') continue;
    if (kind === 'class') {
      if (name !== 'class' || !isThemeClass(value)) continue;
    } else if (kind === 'attribute') {
      if (!isThemeAttribute(name) || !VALUE.test(value)) continue;
    } else continue;
    const n = count(rules);
    if (n === undefined) continue;
    const theme: Theme = { kind, name, value, count: n };
    const key = themeKey(theme);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(theme);
    if (out.length >= MAX_THEMES) break;
  }
  return out;
}

/** A count that is a count, or zero */
export const countOrZero = (value: unknown) => count(value) ?? 0;
