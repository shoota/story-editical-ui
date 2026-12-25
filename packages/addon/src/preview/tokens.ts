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

interface Found {
  declarations: TokenDeclaration[];
  syntax?: string;
  initial?: string;
}

/** The style elements the addon itself writes (overrides and the live preview of a drag) */
const isOwnSheet = (sheet: CSSStyleSheet) => {
  const node = sheet.ownerNode;
  return (
    node instanceof HTMLElement &&
    (node.dataset.storyEditor !== undefined || node.dataset.storyEditorLive !== undefined)
  );
};

/**
 * `@media (prefers-color-scheme: dark)` for a grouping rule, built from the parts the browser
 * already has. (`cssText` would serialize the whole block, which is large for a framework's layer.)
 */
function headOf(rule: CSSRule) {
  const condition = (rule as { conditionText?: string }).conditionText;
  const media = (rule as { media?: MediaList }).media?.mediaText;
  const name = (rule as { name?: string }).name;
  const kind = rule.constructor.name.replace(/^CSS|Rule$/g, '').toLowerCase();
  const detail = condition ?? media ?? name ?? '';
  return clip(`@${kind === 'layerblock' ? 'layer' : kind}${detail ? ` ${detail}` : ''}`, 100);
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
  const seen = new Set<CSSStyleSheet>();
  let unreadable = 0;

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

  const walk = (rules: CSSRuleList, context: string[], selector: string, depth: number) => {
    if (depth > 12) return;
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSStyleRule) {
        declare(rule.style, rule.selectorText, context);
        // Nested rules; engines without CSS nesting have no `cssRules` on a style rule
        if (rule.cssRules?.length) walk(rule.cssRules, context, rule.selectorText, depth + 1);
      } else if (typeof CSSPropertyRule !== 'undefined' && rule instanceof CSSPropertyRule) {
        if (isTokenName(rule.name)) {
          const current = entry(rule.name);
          current.syntax = clip(rule.syntax, 80);
          current.initial = rule.initialValue ?? undefined;
        }
      } else if (rule instanceof CSSImportRule) {
        if (rule.styleSheet) visit(rule.styleSheet, context, depth + 1);
      } else if ('cssRules' in rule) {
        walk((rule as CSSGroupingRule).cssRules, [...context, headOf(rule)], selector, depth + 1);
      } else if ('style' in rule) {
        // `CSSNestedDeclarations`: `:root { @media (…) { --bg: … } }` reports the declarations here
        declare((rule as CSSStyleRule).style, selector, context);
      }
    }
  };

  const visit = (sheet: CSSStyleSheet, context: string[], depth: number) => {
    if (seen.has(sheet) || sheet.disabled || isOwnSheet(sheet)) return;
    seen.add(sheet);
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      unreadable++;
      return;
    }
    walk(rules, context, '', depth);
  };

  for (const sheet of Array.from(document.styleSheets)) visit(sheet, [], 0);
  for (const sheet of document.adoptedStyleSheets) visit(sheet, [], 0);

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

const THROTTLE_MS = 250;

/**
 * Sends the catalog now, and again whenever the stylesheets or the theme of the page change
 * (HMR of a CSS file, a stylesheet that finishes loading, a theme attribute on `html`, the system
 * color scheme). Identical catalogs are not sent twice. Returns a function that sends it again.
 *
 * Not noticed: rules added with `insertRule` or `replaceSync` (some CSS-in-JS libraries), and a
 * theme switch made on an element inside the story's root.
 */
export function watchTokens(emit: (catalog: TokenCatalog) => void) {
  let last = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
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
  // At most one run per interval, so a page that changes its head all the time still gets a catalog
  const schedule = () => {
    timer ??= setTimeout(() => {
      timer = undefined;
      send(false);
    }, THROTTLE_MS);
  };

  const isOurs = (node: Node) => {
    const element = node instanceof Element ? node : node.parentElement;
    return Boolean(
      element?.closest(`style[data-story-editor], style[data-story-editor-live], [${UI_ATTR}]`),
    );
  };

  new MutationObserver((records) => {
    if (records.some((record) => !isOurs(record.target))) schedule();
  }).observe(document.head, {
    childList: true,
    subtree: true,
    characterData: true,
    // A theme stylesheet switched on and off, or pointed somewhere else
    attributes: true,
    attributeFilter: ['disabled', 'media', 'href', 'rel'],
  });

  // Theme switches are usually an attribute or a class on `html` or `body`
  const themeObserver = new MutationObserver((records) => {
    if (records.some((record) => record.attributeName !== 'data-se-editing')) schedule();
  });
  themeObserver.observe(document.documentElement, { attributes: true });
  themeObserver.observe(document.body, { attributes: true });

  // A <link> added to the head is empty until it has loaded
  // (`load` does not bubble, so it is caught on the way down; images and scripts are not stylesheets)
  document.addEventListener(
    'load',
    (event) => {
      if (event.target instanceof HTMLLinkElement || event.target instanceof HTMLStyleElement) {
        schedule();
      }
    },
    true,
  );
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', schedule);

  send(true);
  /** Sends the catalog again; without `force`, only when it has changed */
  return (force = true) => send(force);
}
