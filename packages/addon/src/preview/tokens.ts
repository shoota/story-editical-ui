import {
  classifyValue,
  clip,
  isTokenName,
  MAX_DECLARATIONS,
  MAX_TOKENS,
  type TokenCatalog,
  type TokenDeclaration,
  type Token,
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

/** `@media (prefers-color-scheme: dark)` for the head of a grouping rule */
const headOf = (rule: CSSRule) =>
  clip(rule.cssText.slice(0, rule.cssText.indexOf('{')).trim(), 100);

/**
 * Finds every custom property declared in the stylesheets of this page: rules at the top level, in
 * `@media` / `@supports` / `@layer` / `@container` blocks, in nested rules and in `@import`ed
 * sheets, plus `@property` registrations. Sheets the browser will not let us read (cross-origin
 * without CORS) are counted and skipped.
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

  const walk = (rules: CSSRuleList, context: string[], depth: number) => {
    if (depth > 12) return;
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSStyleRule) {
        for (let i = 0; i < rule.style.length; i++) {
          const name = rule.style[i];
          if (!name?.startsWith('--') || !isTokenName(name)) continue;
          const current = entry(name);
          if (current.declarations.length < MAX_DECLARATIONS) {
            current.declarations.push({
              selector: clip(rule.selectorText),
              value: clip(rule.style.getPropertyValue(name).trim(), 200),
              context,
            });
          }
        }
        if (rule.cssRules.length) walk(rule.cssRules, context, depth + 1);
      } else if (typeof CSSPropertyRule !== 'undefined' && rule instanceof CSSPropertyRule) {
        if (isTokenName(rule.name)) {
          const current = entry(rule.name);
          current.syntax = rule.syntax;
          current.initial = rule.initialValue ?? undefined;
        }
      } else if (rule instanceof CSSImportRule) {
        if (rule.styleSheet) visit(rule.styleSheet, context, depth + 1);
      } else if ('cssRules' in rule) {
        walk((rule as CSSGroupingRule).cssRules, [...context, headOf(rule)], depth + 1);
      }
    }
  };

  const visit = (sheet: CSSStyleSheet, context: string[], depth: number) => {
    if (seen.has(sheet) || isOwnSheet(sheet)) return;
    seen.add(sheet);
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      unreadable++;
      return;
    }
    walk(rules, context, depth);
  };

  for (const sheet of Array.from(document.styleSheets)) visit(sheet, [], 0);
  for (const sheet of document.adoptedStyleSheets) visit(sheet, [], 0);

  // Resolve values where the story is rendered, so theme attributes and `var()` aliases count
  const scope = [...mounts.values()][0]?.root ?? document.documentElement;
  const computed = getComputedStyle(scope);
  const supports = (property: string, value: string) => CSS.supports(property, value);

  const names = [...found.keys()].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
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
  return { tokens, truncated: names.length > MAX_TOKENS, unreadable };
}

const THROTTLE_MS = 250;

/**
 * Sends the catalog now, and again whenever the stylesheets or the theme of the page change
 * (HMR of a CSS file, a theme attribute on `html`). Identical catalogs are not sent twice.
 */
export function watchTokens(emit: (catalog: TokenCatalog) => void) {
  let last = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  const send = (force: boolean) => {
    const catalog = collectTokens();
    const serialized = JSON.stringify(catalog);
    if (!force && serialized === last) return;
    last = serialized;
    emit(catalog);
  };
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => send(false), THROTTLE_MS);
  };

  const isOurs = (node: Node) => {
    const element = node instanceof Element ? node : node.parentElement;
    return Boolean(
      element?.closest(`style[data-story-editor], style[data-story-editor-live], [${UI_ATTR}]`),
    );
  };

  new MutationObserver((records) => {
    if (records.some((record) => !isOurs(record.target))) schedule();
  }).observe(document.head, { childList: true, subtree: true, characterData: true });

  // Theme switches are usually an attribute or a class on `html` or `body`
  const themeObserver = new MutationObserver((records) => {
    if (records.some((record) => !record.attributeName?.startsWith('data-se'))) schedule();
  });
  themeObserver.observe(document.documentElement, { attributes: true });
  themeObserver.observe(document.body, { attributes: true });

  send(true);
  return () => send(true);
}
