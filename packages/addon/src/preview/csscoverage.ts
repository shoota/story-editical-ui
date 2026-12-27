import {
  closeOver,
  conditionTokens,
  type CssCoverageReport,
  hasUnreadableText,
  readBlock,
  referencedTokens,
} from '../shared/csscoverage.ts';
import { matchableNested, mentionsState } from '../shared/rules.ts';
import { collectClasses } from './classes.ts';
import { UI_ATTR } from './overlay.ts';
import { selectorsOf, type StyledRule } from './rules.ts';
import { walkStyleSheets } from './stylesheets.ts';
import { collectTokens } from './tokens.ts';

/** How long the elements may be read, and then the rules, so that a huge page cannot hold the preview for long */
const ELEMENT_BUDGET_MS = 1000;
const RULE_BUDGET_MS = 2000;
const INLINE_BUDGET_MS = 500;
/** Elements read, and `style` attributes read */
const MAX_ELEMENTS = 100_000;
const MAX_INLINE = 10_000;
/** Pairs of tokens one reading the other that are kept */
const MAX_EDGES = 200_000;
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
/** A block that may read a token: `var()`, or `style()` of `if()` */
const READS = /(?:var|style)\(/i;

/**
 * Reads which classes and tokens of the page's stylesheets the screen uses. The screen is the
 * page the preview shows, with everything in it: a portal outside the story's root (a dialog) is
 * part of it and so are `<html>` and `<body>`. Only what is written for the editor itself is left
 * out.
 *
 * A class is used when an element has it. A token is used when a rule that applies reads it
 * (`var(--x)`), or a `style` attribute does, or the value of a token that is used does
 * (`--accent: var(--indigo-9)`). A rule applies when its selector, taken without the states and
 * pseudo-elements, matches an element, wherever the rule is written: a rule inside an `@media`
 * that is not on now still counts, because the page can change what it asks. A rule that cannot
 * be matched to the page (a selector the browser does not take, keyframes, anything inside
 * `@scope`) counts as applying. What cannot be read at all is counted, and the report is then not
 * complete: shadow roots, a declaration the browser kept no text of, a sheet that is not there.
 * Nothing is changed: the page is only read.
 */
export function scanCssCoverage(storyId: string): CssCoverageReport {
  let truncated = false;
  const classCatalog = collectClasses();
  const tokenCatalog = collectTokens();

  // Classes: every element's own. Presentation attributes of SVG (`fill="var(--x)"`) read tokens
  // too, so they are read on the same walk
  const direct = new Set<string>();
  const onScreen = new Set<string>();
  let elements = 0;
  let shadowRoots = 0;
  const readElement = (element: Element) => {
    elements++;
    for (const name of element.classList) onScreen.add(name);
    // What a shadow root holds is not entered
    if (element.shadowRoot) shadowRoots++;
    if (element.namespaceURI === SVG_NAMESPACE) {
      for (const attribute of Array.from(element.attributes)) {
        if (attribute.value.includes('(')) {
          for (const name of referencedTokens(attribute.value)) direct.add(name);
        }
      }
    }
  };
  const elementsStarted = performance.now();
  readElement(document.documentElement);
  const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_ELEMENT, {
    // The editor's own elements and what is inside them
    acceptNode: (node) =>
      (node as Element).hasAttribute(UI_ATTR) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (
      elements >= MAX_ELEMENTS ||
      (elements % 256 === 0 && stopped(elementsStarted, ELEMENT_BUDGET_MS))
    ) {
      truncated = true;
      break;
    }
    readElement(node as Element);
  }

  // Tokens: what the rules that apply and the `style` attributes read, and what the tokens they
  // read read in turn
  const edges = new Map<string, Set<string>>();
  let edgeCount = 0;
  const take = (style: CSSStyleDeclaration, cssText: string) => {
    const customs: Array<[string, string]> = [];
    for (let i = 0; i < style.length; i++) {
      const name = style[i]!;
      if (name.startsWith('--')) customs.push([name, style.getPropertyValue(name)]);
    }
    const block = readBlock(cssText, customs);
    for (const name of block.direct) direct.add(name);
    for (const [from, to] of block.edges) {
      let known = edges.get(from);
      if (!known) edges.set(from, (known = new Set()));
      for (const name of to) {
        if (known.has(name)) continue;
        // Past the limit what a token reads is not kept, so a use may be missed
        if (edgeCount >= MAX_EDGES) {
          truncated = true;
          return;
        }
        known.add(name);
        edgeCount++;
      }
    }
  };

  let rules = 0;
  let assumed = 0;
  let lost = 0;
  const rulesStarted = performance.now();
  let rulesDone = false;
  const look = (rule: StyledRule, context: string[]) => {
    if (rulesDone) return;
    if (stopped(rulesStarted, RULE_BUDGET_MS)) {
      rulesDone = true;
      truncated = true;
      return;
    }
    const cssText = rule.style.cssText;
    const unreadableText = hasUnreadableText(cssText);
    // A rule that reads no token has nothing to say, so what it matches is not asked
    if (!unreadableText && !READS.test(cssText)) return;
    rules++;
    let applies = true;
    const selector = matchableNested(selectorsOf(rule));
    if (context.some((head) => head.startsWith('@scope'))) {
      // `:scope` and `&` mean the scope's own root in there, which the selector alone does not say
      assumed++;
    } else if (selector === undefined) assumed++;
    else {
      try {
        applies = document.querySelector(selector) !== null;
      } catch {
        // A selector the browser does not take (`:-moz-focusring` in Chromium)
        assumed++;
      }
      // A state inside `:is()` or `:not()` is left in the selector: the rule may apply when it is there
      if (!applies && mentionsState(selector)) {
        applies = true;
        assumed++;
      }
    }
    if (applies) {
      if (unreadableText) lost++;
      take(rule.style, cssText);
    }
  };

  const { unreadable, tooDeep } = walkStyleSheets(
    {
      style: (rule, context) => look(rule, context),
      declarations: (style, _selector, context, rule) => {
        if (rule.constructor.name === 'CSSNestedDeclarations') look(rule as StyledRule, context);
        else if (!rulesDone) {
          // Keyframes, `@font-face`, `@page`: what applies them is not known here, so they apply
          const cssText = style.cssText;
          const unreadableText = hasUnreadableText(cssText);
          if (unreadableText || READS.test(cssText)) {
            rules++;
            assumed++;
            if (unreadableText) lost++;
            take(style, cssText);
          }
        }
      },
      // `@container style(--theme: dark)` reads `--theme`, and `@supports (width: var(--x))` too
      group: (rule) => {
        const kind = rule.constructor.name;
        const condition = (rule as { conditionText?: string }).conditionText ?? '';
        if (kind === 'CSSContainerRule') {
          for (const name of conditionTokens(condition)) direct.add(name);
        } else if (kind === 'CSSSupportsRule') {
          for (const name of referencedTokens(condition)) direct.add(name);
        }
      },
    },
    { edits: true },
  );
  if (tooDeep > 0) truncated = true;

  const inlineStarted = performance.now();
  const styled = document.querySelectorAll('[style]');
  for (let i = 0; i < styled.length; i++) {
    if (i >= MAX_INLINE || stopped(inlineStarted, INLINE_BUDGET_MS)) {
      truncated = true;
      break;
    }
    const element = styled[i]!;
    if (element.closest(`[${UI_ATTR}]`)) continue;
    if (element instanceof HTMLElement || element instanceof SVGElement) {
      const cssText = element.style.cssText;
      const unreadableText = hasUnreadableText(cssText);
      if (unreadableText) lost++;
      if (unreadableText || READS.test(cssText)) take(element.style, cssText);
    }
  }

  // A `<link>` that has not loaded (or never will) is a sheet that is not there: what it holds is not known
  let pending = 0;
  for (const link of document.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet" i]')) {
    if (link.sheet !== null || link.disabled || link.relList.contains('alternate')) continue;
    if (!link.closest(`[${UI_ATTR}]`)) pending++;
  }

  const used = closeOver(direct, edges);
  const classNames = classCatalog.classes.map((entry) => entry.name);
  const tokenNames = tokenCatalog.tokens.map((token) => token.name);
  return {
    storyId,
    classes: {
      used: classNames.filter((name) => onScreen.has(name)),
      unused: classNames.filter((name) => !onScreen.has(name)),
    },
    tokens: {
      used: tokenNames.filter((name) => used.has(name)),
      unused: tokenNames.filter((name) => !used.has(name)),
    },
    elements,
    rules,
    assumed,
    unreadable: Math.max(classCatalog.unreadable, tokenCatalog.unreadable, unreadable) + pending,
    shadowRoots,
    lost,
    skipped: classCatalog.skipped,
    classesTruncated: classCatalog.truncated,
    tokensTruncated: tokenCatalog.truncated,
    truncated,
  };
}

const stopped = (started: number, budgetMs: number) => performance.now() - started > budgetMs;
