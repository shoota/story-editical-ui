import { type Original, originalTextOf } from '../shared/media-rewriter.ts';
import { clip } from '../shared/tokens.ts';
import { UI_ATTR } from './overlay.ts';

// What the preview knows about the page's stylesheets. Design tokens and classes are both read
// from them, so the walk and the watcher are shared: one set of observers, however many catalogs.

/** The rules the addon has put into the page's own sheets (copies that force a state): not the page's, so no catalog reads them */
export const ownRules = new WeakSet<CSSRule>();

/**
 * The style elements the addon itself writes: the overrides (what the user changed and saved or
 * has as a draft) and the live preview of a drag. A scan that asks what the user has written in
 * this tool can ask for the overrides; the live preview is never the page's
 */
const isOwnSheet = (sheet: CSSStyleSheet, withEdits: boolean) => {
  const node = sheet.ownerNode;
  if (!(node instanceof HTMLElement)) return false;
  if (node.dataset.storyEditorLive !== undefined) return true;
  return node.dataset.storyEditor !== undefined && !withEdits;
};

/** Whether a rule is in the sheet that the addon writes the overrides in */
export function isEditsSheet(rule: CSSRule): boolean {
  const node = rule.parentStyleSheet?.ownerNode;
  return node instanceof HTMLElement && node.dataset.storyEditor !== undefined;
}

/**
 * `@media (prefers-color-scheme: dark)` for a grouping rule, built from the parts the browser
 * already has. (`cssText` would serialize the whole block, which is large for a framework's layer.)
 */
function headOf(rule: CSSRule) {
  // The text of a `@media` rule is not the emulation's: it is what the page wrote
  const condition =
    rule instanceof CSSMediaRule
      ? mediaTextOf(rule.media)
      : (rule as { conditionText?: string }).conditionText;
  const name = (rule as { name?: string }).name;
  const kind = rule.constructor.name.replace(/^CSS|Rule$/g, '').toLowerCase();
  const detail = condition ?? name ?? '';
  return clip(`@${kind === 'layerblock' ? 'layer' : kind}${detail ? ` ${detail}` : ''}`, 100);
}

/**
 * The text a media query had before the emulation of media preferences rewrote it (feature
 * `mediaEmulation`). Whatever reports the text of a query to the user, or reads a breakpoint or a
 * theme from it, asks here, so that the constants the emulation writes are never seen
 */
export const mediaOriginals = new WeakMap<MediaList, Original>();

/** The text of a media list as the page wrote it (a text the page has written over ours is its own) */
export const mediaTextOf = (list: MediaList): string => originalTextOf(mediaOriginals, list);

export interface RuleVisitor {
  /** A style sheet that is read (also one that cannot be: its own media list can), before its rules */
  sheet?(sheet: CSSStyleSheet): void;
  /** An `@import` rule, before the sheet it brings in */
  importRule?(rule: CSSImportRule): void;
  /** A style rule, also one written inside another (`parent` is then the selector it is nested in) */
  style?(rule: CSSStyleRule, context: string[], parent: string): void;
  /** Declarations written straight inside a nested at-rule (`CSSNestedDeclarations`) */
  declarations?(
    style: CSSStyleDeclaration,
    selector: string,
    context: string[],
    rule: CSSRule,
  ): void;
  property?(rule: CSSPropertyRule): void;
  /** An at-rule that holds rules (`@media`, `@container`, `@layer`, `@keyframes`…), before the rules in it */
  group?(rule: CSSGroupingRule, context: string[]): void;
}

const MAX_DEPTH = 12;

/**
 * Walks every rule of the page's stylesheets: the top level, `@media` / `@supports` / `@layer` /
 * `@container` blocks, nested rules and `@import`ed sheets, in document order. Sheets the browser
 * will not let us read (cross-origin without CORS) are counted and skipped, and so are disabled
 * sheets (unless `disabled` asks for them) and the addon's own. Rules nested deeper than a page has any reason to write them are
 * counted (`tooDeep`) and skipped.
 */
export function walkStyleSheets(
  visitor: RuleVisitor,
  options: { edits?: boolean; disabled?: boolean } = {},
): { unreadable: number; tooDeep: number } {
  const seen = new Set<CSSStyleSheet>();
  let unreadable = 0;
  let tooDeep = 0;

  const walk = (rules: CSSRuleList, context: string[], parent: string, depth: number) => {
    if (depth > MAX_DEPTH) {
      // Not read: a scan that must know it has seen everything has to be told
      if (rules.length > 0) tooDeep++;
      return;
    }
    for (const rule of Array.from(rules)) {
      if (ownRules.has(rule)) continue;
      if (rule instanceof CSSStyleRule) {
        visitor.style?.(rule, context, parent);
        // Engines without CSS nesting have no `cssRules` on a style rule
        if (rule.cssRules?.length) walk(rule.cssRules, context, rule.selectorText, depth + 1);
      } else if (typeof CSSPropertyRule !== 'undefined' && rule instanceof CSSPropertyRule) {
        visitor.property?.(rule);
      } else if (rule instanceof CSSImportRule) {
        visitor.importRule?.(rule);
        if (rule.styleSheet) visit(rule.styleSheet, context, depth + 1);
        // Not loaded (yet), or not loaded at all: what it holds is not known
        else unreadable++;
      } else if ('cssRules' in rule) {
        visitor.group?.(rule as CSSGroupingRule, context);
        // `@page` holds margin rules and has declarations of its own
        if ('style' in rule) {
          visitor.declarations?.((rule as CSSStyleRule).style, parent, context, rule);
        }
        walk((rule as CSSGroupingRule).cssRules, [...context, headOf(rule)], parent, depth + 1);
      } else if ('style' in rule) {
        // `:root { @media (…) { --bg: … } }` reports the declarations as this kind of rule
        visitor.declarations?.((rule as CSSStyleRule).style, parent, context, rule);
      }
    }
  };

  const visit = (sheet: CSSStyleSheet, context: string[], depth: number) => {
    if (seen.has(sheet) || isOwnSheet(sheet, options.edits === true)) return;
    // A disabled sheet applies nothing, so what reads rules skips it; what writes into it (the media
    // emulation) asks for it, so that it is not left behind when the page enables it again
    if (sheet.disabled && options.disabled !== true) return;
    seen.add(sheet);
    visitor.sheet?.(sheet);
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
  // WebKit leaves a sheet out of `document.styleSheets` while an `@import` in it has not loaded, though the
  // element has it (its own rules are there, and the import says it is not loaded). Without this the sheet is
  // not read and not counted as one that could not be
  for (const element of document.querySelectorAll<HTMLStyleElement | HTMLLinkElement>(
    'style, link[rel~="stylesheet" i]',
  )) {
    if (element.sheet) visit(element.sheet, [], 0);
  }
  for (const sheet of document.adoptedStyleSheets) visit(sheet, [], 0);
  return { unreadable, tooDeep };
}

const THROTTLE_MS = 250;
const listeners = new Set<() => void>();
let started = false;
let timer: ReturnType<typeof setTimeout> | undefined;

/** At most one run per interval, so a page that changes its head all the time still gets a catalog */
function schedule() {
  timer ??= setTimeout(() => {
    timer = undefined;
    for (const listener of listeners) listener();
  }, THROTTLE_MS);
}

const isOurs = (node: Node) => {
  const element = node instanceof Element ? node : node.parentElement;
  return Boolean(
    element?.closest(`style[data-story-editor], style[data-story-editor-live], [${UI_ATTR}]`),
  );
};

/** The addon adding or removing its own `<style>` elements in the head changes no stylesheet that matters */
function isOwnChange(record: MutationRecord) {
  if (isOurs(record.target)) return true;
  if (record.type !== 'childList') return false;
  const nodes = [...record.addedNodes, ...record.removedNodes];
  return nodes.length > 0 && nodes.every(isOurs);
}

function start() {
  if (started) return;
  started = true;
  new MutationObserver((records) => {
    if (records.some((record) => !isOwnChange(record))) schedule();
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
    // The editor's own marks (`data-se-editing`, `data-se-force`) are not a theme
    if (records.some((record) => !record.attributeName?.startsWith('data-se-'))) schedule();
  });
  themeObserver.observe(document.documentElement, { attributes: true });
  themeObserver.observe(document.body, { attributes: true });

  // A <link> added to the head is empty until it has loaded. `load` does not bubble, so it is
  // caught on the way down; images and scripts are not stylesheets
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
}

/**
 * Calls `listener` (throttled) whenever the page's stylesheets or its theme change: HMR of a CSS
 * file, a stylesheet that finishes loading, a theme attribute on `html`, the system color scheme.
 *
 * Not noticed: rules added with `insertRule` or `replaceSync` (some CSS-in-JS libraries), and a
 * theme switch made on an element inside the story's root.
 */
export function onStylesChanged(listener: () => void) {
  listeners.add(listener);
  start();
  return () => listeners.delete(listener);
}
