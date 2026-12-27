import {
  closeOver,
  conditionTokens,
  type CssCoverageReport,
  readBlock,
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
 * be matched to the page (a selector the browser does not take, keyframes) counts as applying.
 * Nothing is changed: the page is only read.
 */
export function scanCssCoverage(storyId: string): CssCoverageReport {
  let truncated = false;
  const classCatalog = collectClasses();
  const tokenCatalog = collectTokens();

  // Classes: every element's own
  const onScreen = new Set<string>();
  let elements = 0;
  const addClasses = (element: Element) => {
    elements++;
    for (const name of element.classList) onScreen.add(name);
  };
  const elementsStarted = performance.now();
  addClasses(document.documentElement);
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
    addClasses(node as Element);
  }

  // Tokens: what the rules that apply and the `style` attributes read, and what the tokens they
  // read read in turn
  const direct = new Set<string>();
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
  const rulesStarted = performance.now();
  let rulesDone = false;
  const look = (rule: StyledRule) => {
    if (rulesDone) return;
    if (stopped(rulesStarted, RULE_BUDGET_MS)) {
      rulesDone = true;
      truncated = true;
      return;
    }
    const cssText = rule.style.cssText;
    // A rule that reads no token has nothing to say, so what it matches is not asked
    if (!/var\(/i.test(cssText)) return;
    rules++;
    let applies = true;
    const selector = matchableNested(selectorsOf(rule));
    if (selector === undefined) assumed++;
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
    if (applies) take(rule.style, cssText);
  };

  const { unreadable, tooDeep } = walkStyleSheets(
    {
      style: (rule) => look(rule),
      declarations: (style, _selector, _context, rule) => {
        if (rule.constructor.name === 'CSSNestedDeclarations') look(rule as StyledRule);
        else if (!rulesDone) {
          // Keyframes, `@font-face`, `@page`: what applies them is not known here, so they apply
          const cssText = style.cssText;
          if (/var\(/i.test(cssText)) {
            rules++;
            assumed++;
            take(style, cssText);
          }
        }
      },
      // `@container style(--theme: dark)` reads `--theme`
      group: (rule) => {
        if (rule.constructor.name !== 'CSSContainerRule') return;
        const condition = (rule as { conditionText?: string }).conditionText ?? '';
        for (const name of conditionTokens(condition)) direct.add(name);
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
      if (/var\(/i.test(cssText)) take(element.style, cssText);
    }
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
    unreadable: Math.max(classCatalog.unreadable, tokenCatalog.unreadable, unreadable),
    skipped: classCatalog.skipped,
    classesTruncated: classCatalog.truncated,
    tokensTruncated: tokenCatalog.truncated,
    truncated,
  };
}

const stopped = (started: number, budgetMs: number) => performance.now() - started > budgetMs;
