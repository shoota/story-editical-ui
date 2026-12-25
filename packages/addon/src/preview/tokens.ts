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
import { onStylesChanged, walkStyleSheets } from './stylesheets.ts';

interface Found {
  declarations: TokenDeclaration[];
  syntax?: string;
  initial?: string;
}

const collator = new Intl.Collator('en', { numeric: true });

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
          context,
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
  const scope = [...mounts.values()][0]?.root ?? document.documentElement;
  const computed = getComputedStyle(scope);
  const supports = (property: string, value: string) => CSS.supports(property, value);

  const names = [...found.keys()].sort(collator.compare);
  const tokens: Token[] = names.slice(0, MAX_TOKENS).map((name) => {
    const current = found.get(name)!;
    const value = clip(
      computed.getPropertyValue(name).trim() ||
        current.declarations[0]?.value ||
        current.initial ||
        '',
      200,
    );
    return {
      name,
      value,
      type: classifyValue({ name, value, syntax: current.syntax }, supports),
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
  onStylesChanged(() => send(false));
  send(true);
  return (force = true) => send(force);
}
