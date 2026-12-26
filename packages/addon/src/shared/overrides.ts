import { type Args, sameArgs, sanitizeArgs } from './args.ts';
import { applyClassPatch, normalizeClasses } from './classes.ts';
import { type DesignDoc, parseDesign, sameDesign, selectorNode, walkNodes } from './design.ts';
import {
  type EditPatch,
  type EditTarget,
  type ElementOverride,
  MAX_VALUE_LENGTH,
  ROOT_ATTR,
  STYLE_PROPERTIES,
  STYLE_PROPERTY_DEFS,
} from './protocol.ts';

// Unsaved edits live in sessionStorage. Preview iframes in the same tab (including the compare
// pane) can follow them through the `storage` event, and they survive a reload
export const DRAFT_KEY = 'story-editor:drafts';

/**
 * The unsaved edits of one story: the overrides and, on a design page, the document. They are one
 * draft so that one undo history covers both
 */
export interface Draft {
  overrides: ElementOverride[];
  design?: DesignDoc;
  /** Args the editor has set (a text that is the value of an arg is edited through the arg) */
  args?: Args;
}

export type Drafts = Record<string, Draft>;

/**
 * Reads the drafts out of sessionStorage. A draft saved before design pages existed is a bare
 * list of overrides and is read as such. The document inside a draft is checked here, so nothing
 * that reads drafts has to check it again; a draft whose document is not valid loses the document
 */
/**
 * Whether a story id may be a key of the drafts. Ids are not limited to ASCII (Storybook keeps
 * letters of other scripts), so only what would reach the object's prototype is refused: every
 * name an object has before anything is put in it (`toString`, `hasOwnProperty`, `__proto__`...)
 */
export const isDraftKey = (key: unknown): key is string =>
  typeof key === 'string' &&
  key.length > 0 &&
  key.length <= 400 &&
  !(key in Object.prototype) &&
  key !== 'prototype';

export function parseDrafts(raw: string | null): Drafts {
  // The preview reads the drafts on every change of the page, and the same text arrives many times
  if (raw === lastRaw && lastDrafts) return lastDrafts;
  lastRaw = raw;
  lastDrafts = readDrafts(raw);
  return lastDrafts;
}

let lastRaw: string | null | undefined;
let lastDrafts: Drafts | undefined;

/**
 * What a draft keeps of its overrides: objects with a tag and the selector shape the editor writes.
 * Anything can be in sessionStorage, and a selector that is not of that shape could close its
 * rule or reach outside the story's root
 */
const keepOverrides = (list: unknown[]) =>
  list.filter((item): item is ElementOverride => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
    const { selector, tag } = item as { selector?: unknown; tag?: unknown };
    return typeof selector === 'string' && isOverrideSelector(selector) && typeof tag === 'string';
  });

/**
 * The document of a draft counts only for a story that has one saved: the preview ignores it
 * otherwise, so nothing else may act on it (it would be saved into a story that is not a page)
 */
export const withoutStrayDesign = (draft: Draft | undefined, savedDesign: unknown) =>
  draft?.design && !savedDesign
    ? { overrides: draft.overrides, ...(draft.args ? { args: draft.args } : {}) }
    : draft;

/** An edit never names a node that is not on the page: the node's id could be handed out again */
export function withoutOrphanOverrides(draft: Draft): Draft {
  if (!draft.design) return draft;
  const ids = new Set<string>();
  walkNodes(draft.design.nodes, (node) => ids.add(node.id));
  const overrides = draft.overrides.filter((override) => {
    const node = selectorNode(override.selector);
    return !node || ids.has(node);
  });
  return overrides.length === draft.overrides.length ? draft : { ...draft, overrides };
}

function readDrafts(raw: string | null): Drafts {
  try {
    const parsed: unknown = JSON.parse(raw ?? '{}');
    const drafts: Drafts = {};
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return drafts;
    for (const [storyId, value] of Object.entries(parsed)) {
      if (!isDraftKey(storyId)) continue;
      if (Array.isArray(value)) {
        drafts[storyId] = { overrides: keepOverrides(value) };
      } else if (value && typeof value === 'object') {
        const { overrides, design, args } = value as {
          overrides?: unknown;
          design?: unknown;
          args?: unknown;
        };
        const draft: Draft = {
          overrides: Array.isArray(overrides) ? keepOverrides(overrides) : [],
        };
        const doc = design === undefined ? undefined : parseDesign(design);
        if (doc) draft.design = doc;
        const kept = sanitizeArgs(args);
        if (Object.keys(kept).length > 0) draft.args = kept;
        drafts[storyId] = draft;
      }
    }
    return drafts;
  } catch {
    return {};
  }
}

export const sameDraft = (a: Draft, b: Draft) =>
  sameOverrides(a.overrides, b.overrides) &&
  sameDesign(a.design, b.design) &&
  sameArgs(a.args, b.args);

const KINDS = new Map<string, string>(STYLE_PROPERTY_DEFS.map((def) => [def.name, def.kind]));
const ORDER = new Map<string, number>(STYLE_PROPERTIES.map((name, index) => [name, index]));

/** A bare number for a length property is treated as px (opacity, font-weight, etc. are left as is) */
export function normalizeValue(property: string, value: string) {
  const trimmed = value.trim();
  const bare = /^-?(\d+|\d*\.\d+)$/.test(trimmed);
  return bare && KINDS.get(property) === 'length' && Number(trimmed) !== 0
    ? `${trimmed}px`
    : trimmed;
}

/** Limits on what one story can hold. A forged save request cannot grow a file without bound */
export const MAX_OVERRIDES = 1000;
export const MAX_STYLE_KEYS = 100;
const MAX_SELECTOR_LENGTH = 1000;

const STEP = '[A-Za-z][A-Za-z0-9_-]*:nth-of-type\\(\\d{1,5}\\)';
const ROOT_PATH = new RegExp(`^(?:body )?> ${STEP}(?: > ${STEP})*$`);
const NODE_PATH = new RegExp(`^\\[data-se-node="n\\d{1,6}"\\](?: > ${STEP})*$`);

/**
 * The shapes of the selectors the editor writes: a path from the story's root
 * (`> tag:nth-of-type(1) > tag:nth-of-type(2)`, or the same after `body ` for something rendered
 * outside the root, as portals are), and on a design page a path from the element a node renders
 * (`[data-se-node="n3"] > tag:nth-of-type(1)`). Nothing else can be saved, so a selector can
 * neither close a rule nor reach outside its element.
 */
export const isOverrideSelector = (selector: string) =>
  selector.length <= MAX_SELECTOR_LENGTH && (ROOT_PATH.test(selector) || NODE_PATH.test(selector));

/** Letters in camelCase only. Names starting with `--custom` or `-webkit-` are not accepted */
export const isStyleName = (name: string) => /^[a-z][a-zA-Z]*$/.test(name) && name.length <= 60;

/** Turns kebab-case input such as `font-size` into the camelCase that gets saved */
export const toCamelCase = (name: string) =>
  name.trim().replace(/-([a-z])/g, (_, char: string) => char.toUpperCase());

export const toKebabCase = (property: string) =>
  property.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`);

// CSS functions allowed inside a value. Anything that loads external resources, such as `url()`, is excluded
const ALLOWED_FUNCTIONS = new Set(
  (
    'rgb rgba hsl hsla hwb lab lch oklab oklch color color-mix light-dark ' +
    'calc min max clamp var abs sign round mod rem sin cos tan asin acos atan atan2 pow sqrt hypot log exp ' +
    'linear-gradient radial-gradient conic-gradient repeating-linear-gradient ' +
    'repeating-radial-gradient repeating-conic-gradient ' +
    'translate translatex translatey translatez translate3d scale scalex scaley scalez scale3d ' +
    'rotate rotatex rotatey rotatez rotate3d skew skewx skewy matrix matrix3d perspective ' +
    'cubic-bezier steps blur brightness contrast drop-shadow grayscale hue-rotate invert saturate ' +
    'sepia opacity minmax repeat fit-content'
  ).split(' '),
);

/**
 * Parentheses close and quotes pair up. CSS closes whatever is still open at the end of the input,
 * so `calc(1px` would swallow the rest of the rule it is written into (and the overrides after it).
 * Parentheses inside a quoted string do not count.
 */
function isBalanced(value: string) {
  let depth = 0;
  let quote = '';
  for (const char of value) {
    if (quote) {
      if (char === quote) quote = '';
    } else if (char === '"' || char === "'") quote = char;
    else if (char === '(') depth++;
    else if (char === ')' && --depth < 0) return false;
  }
  return depth === 0 && quote === '';
}

/**
 * Whether a CSS value is safe to save. It must not contain characters that close a block,
 * comments, escapes or `@`, and must not call functions outside the allowlist
 * (`url()`, `image-set()`, `expression()`, etc.)
 */
export function isSafeCssValue(value: string) {
  if (value.length > MAX_VALUE_LENGTH || /[;{}<>\\@]|\/\*|\*\//.test(value)) return false;
  if (!isBalanced(value)) return false;
  for (const [, name] of value.matchAll(/([a-z][a-z0-9-]*)\s*\(/gi)) {
    if (!ALLOWED_FUNCTIONS.has(name!.toLowerCase())) return false;
  }
  return true;
}

/** Valid (property name, value) pairs. Properties in the table come first in table order, followed by the others sorted by name */
export function styleEntries(style: Record<string, string> | undefined): [string, string][] {
  return Object.entries(style ?? {})
    .flatMap(([name, raw]): [string, string][] => {
      const value = typeof raw === 'string' ? normalizeValue(name, raw) : '';
      return value && isStyleName(name) && isSafeCssValue(value) ? [[name, value]] : [];
    })
    .sort(
      ([a], [b]) => (ORDER.get(a) ?? Infinity) - (ORDER.get(b) ?? Infinity) || a.localeCompare(b),
    );
}

/** Removes empty edits, whitespace-only text, and text changes that match the original text */
export function normalizeOverrides(overrides: ElementOverride[]): ElementOverride[] {
  return overrides.flatMap(({ style, hidden, text, textFrom, classes: rawClasses, ...rest }) => {
    const entries = styleEntries(style);
    const classes = normalizeClasses(rawClasses);
    const changed = typeof text === 'string' && text.trim() !== '' && text !== textFrom;
    if (!hidden && !changed && entries.length === 0 && !classes) return [];
    return [
      {
        ...rest,
        ...(hidden ? { hidden } : {}),
        ...(changed ? { text, ...(typeof textFrom === 'string' ? { textFrom } : {}) } : {}),
        ...(entries.length > 0 ? { style: Object.fromEntries(entries) } : {}),
        ...(classes ? { classes } : {}),
      },
    ];
  });
}

/** Applies one action to the edits of a single element */
export function applyPatch(current: ElementOverride, patch: EditPatch): ElementOverride {
  const { hidden, text, textFrom, ...rest } = current;
  const next: ElementOverride = { ...rest };
  const nextHidden = patch.hidden ?? hidden;
  if (nextHidden) next.hidden = true;
  if (patch.text) {
    const { value, from } = patch.text;
    // The patch may come from the preview. Storybook's channel turns a text that looks like a date
    // into a `Date`, so a value that is not text is left out (the edit is ignored, nothing throws)
    if (typeof value === 'string' && typeof from === 'string' && value.trim() && value !== from) {
      next.text = value;
      next.textFrom = from;
    }
  } else if (text !== undefined) {
    next.text = text;
    if (textFrom !== undefined) next.textFrom = textFrom;
  }
  if (patch.style || current.style) next.style = { ...current.style, ...patch.style };
  // `current` may come from a draft or a file, so what is kept is checked again
  const classes = patch.classes
    ? applyClassPatch(current.classes, patch.classes)
    : normalizeClasses(current.classes);
  if (classes) next.classes = classes;
  else delete next.classes;
  return next;
}

/** Applies one action to the list of edits. An element whose edits end up changing nothing is dropped from the list */
export function updateOverrides(
  base: ElementOverride[],
  target: EditTarget,
  patch: EditPatch,
): ElementOverride[] {
  const index = base.findIndex((override) => override.selector === target.selector);
  // Only the fields of a target are used: it may arrive from the preview with anything on it
  const { selector, tag, label, source } = target;
  const fresh: ElementOverride = { selector, tag, label };
  if (typeof source === 'string') fresh.source = source;
  const next = applyPatch(base[index] ?? fresh, patch);
  const empty = normalizeOverrides([next]).length === 0;
  const list = [...base];
  if (index < 0) {
    if (!empty) list.push(next);
  } else if (empty) list.splice(index, 1);
  else list[index] = next;
  return list;
}

/** Checks whether two sets of edits are the same, regardless of key order */
export function sameOverrides(a: ElementOverride[], b: ElementOverride[]) {
  const canonical = (list: ElementOverride[]) =>
    JSON.stringify(normalizeOverrides(list), (_, value) =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).sort(([x], [y]) => x.localeCompare(y)))
        : value,
    );
  return canonical(a) === canonical(b);
}

export function toCssRule(
  storyId: string,
  override: ElementOverride,
  isValid: (property: string, value: string) => boolean,
) {
  const declarations = styleEntries(override.style).flatMap(([property, value]) => {
    const name = toKebabCase(property);
    return isValid(name, value) ? [`${name}: ${value} !important;`] : [];
  });
  if (override.hidden) declarations.push('display: none !important;');
  if (declarations.length === 0) return '';
  const target = override.selector.startsWith('body')
    ? override.selector
    : `[${ROOT_ATTR}="${storyId.replace(/["\\]/g, '\\$&')}"] ${override.selector}`;
  return `${target} { ${declarations.join(' ')} }`;
}

/** Converts a color to the `#rrggbb` form that `<input type="color">` accepts. Returns undefined for colors it cannot parse */
export function colorToHex(color: string): string | undefined {
  const value = color.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(value)?.[1];
  if (hex) {
    const full = hex.length === 3 ? [...hex].map((char) => char + char).join('') : hex;
    return `#${full}`;
  }
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)\s*(?:[,/]\s*[\d.]+%?\s*)?\)$/.exec(value);
  if (!rgb) return undefined;
  const channels = rgb.slice(1, 4).map(Number);
  if (channels.some((channel) => channel > 255)) return undefined;
  return `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}
