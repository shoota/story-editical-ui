import {
  classifyValue,
  clip,
  isTokenName,
  MAX_DECLARATIONS,
  MAX_TOKENS,
  resolveAliases,
  type Token,
  type TokenCatalog,
  type TokenDeclaration,
} from '../shared/tokens.ts';
import { mounts } from './apply.ts';
import { UI_ATTR } from './overlay.ts';
import { onStylesChanged, walkStyleSheets } from './stylesheets.ts';

interface Found {
  declarations: TokenDeclaration[];
  syntax?: string;
  initial?: string;
}

const collator = new Intl.Collator('en', { numeric: true });

/** How far down from the story's root the chain of only children is followed */
/** A value longer than this is typed from what is kept of it (a few thousand characters are a shadow of many layers; more is data) */
const MAX_TYPED_VALUE = 2000;
const MAX_SCOPE_DEPTH = 4;
/** At-rules kept for where a declaration applies (`@media`, `@supports`, … around it) */
const MAX_CONTEXT = 4;

/**
 * The elements a token is read on: the story's root, then its only child, and that one's only
 * child, down to the first element that has none or several (at most `MAX_SCOPE_DEPTH` levels).
 * Custom properties inherit, so the last one holds what the content of the story sees. A design
 * system that wraps its stories in a theme element (Radix Themes declares its scales on
 * `.radix-themes`, not on `:root`) is read right, where reading the root would find them empty.
 */
export function tokenScope(): Element[] {
  const chain: Element[] = [[...mounts.values()][0]?.root ?? document.documentElement];
  while (chain.length <= MAX_SCOPE_DEPTH) {
    const children = [...chain.at(-1)!.children].filter((child) => !child.hasAttribute(UI_ATTR));
    if (children.length !== 1) break;
    chain.push(children[0]!);
  }
  return chain;
}

/**
 * Finds every custom property declared in the stylesheets of this page: rules at the top level, in
 * `@media` / `@supports` / `@layer` / `@container` blocks, in nested rules (including declarations
 * written straight inside a nested at-rule) and in `@import`ed sheets, plus `@property`
 * registrations. Sheets the browser will not let us read (cross-origin without CORS) are counted
 * and skipped. Custom properties set from script (`style.setProperty`) are not found.
 */
export function collectTokens(): TokenCatalog {
  const found = new Map<string, Found>();

  const entry = (name: string) => {
    let current = found.get(name);
    if (!current) found.set(name, (current = { declarations: [] }));
    return current;
  };

  const declare = (style: CSSStyleDeclaration, selector: string, context: string[]) => {
    for (let i = 0; i < style.length; i++) {
      const name = style[i];
      if (!name?.startsWith('--') || !isTokenName(name)) continue;
      const current = entry(name);
      if (current.declarations.length < MAX_DECLARATIONS) {
        current.declarations.push({
          selector: clip(selector),
          value: clip(style.getPropertyValue(name).trim(), 200),
          // The innermost at-rules say when it applies; a hostile sheet could nest many
          context: context.length > MAX_CONTEXT ? context.slice(-MAX_CONTEXT) : context,
        });
      }
    }
  };

  const { unreadable } = walkStyleSheets({
    style: (rule, context) => declare(rule.style, rule.selectorText, context),
    declarations: declare,
    property: (rule) => {
      if (!isTokenName(rule.name)) return;
      const current = entry(rule.name);
      current.syntax = clip(rule.syntax, 80);
      current.initial = rule.initialValue ?? undefined;
    },
  });

  // Resolve values where the story is rendered, so theme attributes and `var()` aliases count
  const computed = getComputedStyle(tokenScope().at(-1)!);
  const supports = (property: string, value: string) => CSS.supports(property, value);

  const names = [...found.keys()].sort(collator.compare);
  const tokens: Token[] = names.slice(0, MAX_TOKENS).map((name) => {
    const current = found.get(name)!;
    const full =
      computed.getPropertyValue(name).trim() ||
      current.declarations[0]?.value ||
      current.initial ||
      '';
    const value = clip(full, 200);
    // The type is read from the whole value: a shadow of several layers is longer than what is
    // kept, and the cut-off text is not a shadow. A value too long for that is read as it is kept
    const whole = full.length <= MAX_TYPED_VALUE ? full : value;
    return {
      name,
      value,
      type: classifyValue({ name, value: whole, syntax: current.syntax }, supports),
      ...(current.syntax ? { syntax: current.syntax } : {}),
      declarations: current.declarations,
    };
  });
  return { tokens: resolveAliases(tokens), truncated: names.length > MAX_TOKENS, unreadable };
}

let lastNames: string[] = [];
let missing: { element: Element; names: string[]; result: string[] } | undefined;

/**
 * The tokens of the last catalog that have no value on `element`: they are declared somewhere
 * (a theme that is not active, a component's own scope) but not here, so `var(--name)` on this
 * element would be invalid and the property would end up unset. Cached per element and catalog;
 * a change that only affects this element is picked up when the catalog is collected again.
 */
export function missingTokens(element: Element): string[] {
  if (missing?.element === element && missing.names === lastNames) return missing.result;
  const computed = getComputedStyle(element);
  const result = lastNames
    .filter((name) => computed.getPropertyValue(name).trim() === '')
    .slice(0, MAX_TOKENS);
  missing = { element, names: lastNames, result };
  return result;
}

/**
 * Sends the catalog now, and again whenever the stylesheets or the theme of the page change.
 * Identical catalogs are not sent twice. Returns a function that sends it again (without `force`,
 * only when it has changed).
 */
export function watchTokens(emit: (catalog: TokenCatalog) => void) {
  let last = '';
  const send = (force: boolean) => {
    let catalog: TokenCatalog;
    try {
      catalog = collectTokens();
    } catch {
      return; // A stylesheet the browser would not let us walk; try again on the next change
    }
    lastNames = catalog.tokens.map((token) => token.name);
    const serialized = JSON.stringify(catalog);
    if (!force && serialized === last) return;
    last = serialized;
    emit(catalog);
  };

  // A theme switch that is not on `html` or `body` is on the element the tokens are read on (the
  // `light` and `dark` class of a Radix `Theme`, a `data-theme` on a wrapper), and a story that
  // renders its wrapper after the catalog was first read gives a new element to read them on
  let scopeTimer: ReturnType<typeof setTimeout> | undefined;
  // How long the last read took: a page that keeps changing its wrapper is read at most about a
  // tenth of the time, whatever the size of the catalog
  let lastCost = 0;
  const scopeObserver = new MutationObserver((records) => {
    const relevant = records.some(
      (record) =>
        record.type === 'childList' ||
        !(record.attributeName === 'style' || record.attributeName?.startsWith('data-se-')),
    );
    if (!relevant) return;
    scopeTimer ??= setTimeout(
      () => {
        scopeTimer = undefined;
        collect(false);
      },
      Math.max(250, lastCost * 10),
    );
  });
  const watchScope = () => {
    scopeObserver.disconnect();
    const chain = tokenScope();
    // Children matter all along the chain: one that is replaced anywhere in it leaves the chain on
    // elements that are no longer in the page, and where it ends it grows when the story renders more
    for (const element of chain)
      scopeObserver.observe(element, { attributes: true, childList: true });
  };
  const collect = (force: boolean) => {
    const started = performance.now();
    send(force);
    lastCost = performance.now() - started;
    watchScope();
  };

  onStylesChanged(() => collect(false));
  collect(true);
  return (force = true) => collect(force);
}
