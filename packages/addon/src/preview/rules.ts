import { matchableNested } from '../shared/rules.ts';
import { isEditsSheet, walkStyleSheets } from './stylesheets.ts';

// Which style rules apply to something in a story. Token lint and (later) the coverage of the
// classes a story uses both start here: the rules of the page's stylesheets, with the at-rules
// around them looked at, and a selector that matches an element of the story.

/** A style rule, or the declarations written inside a nested at-rule or after a nested rule (`CSSNestedDeclarations`) */
export type StyledRule = CSSRule & { style: CSSStyleDeclaration };

export interface RuleHit {
  rule: StyledRule;
  /** The first element of the story that the rule's selector matches */
  element: Element;
  /** Where the rule is written: the page's sheets, or the overrides the addon keeps */
  group: 'sheets' | 'edits';
}

export interface RuleScan {
  /** Rules that apply to something in the story */
  hits: number;
  /** Rules that could not be judged: inside an at-rule that is not looked at, or with a selector the browser would not take */
  notEvaluated: number;
  /** The scan stopped at its time limit */
  truncated: boolean;
  /** Style sheets the browser would not let the page read */
  unreadable: number;
}

export type Activity = 'on' | 'off' | 'unknown';

/**
 * Whether the at-rules around a rule (and the media of its sheet) are in force on this page now.
 * `@media`, `@supports` and `@layer` are judged; anything else (`@container`, `@scope`, …) is
 * unknown, because what they ask depends on an element that is not known here
 */
export function activityOf(
  rule: CSSRule,
  media: (text: string) => boolean,
  supports: (text: string) => boolean,
): Activity {
  // One that is off settles it, wherever it is: `@media (off) { @container … { … } }` is off, not unknown
  let unknown = false;
  for (let parent = rule.parentRule; parent; parent = parent.parentRule) {
    switch (parent.constructor.name) {
      case 'CSSMediaRule':
        if (!media((parent as CSSMediaRule).media.mediaText)) return 'off';
        break;
      case 'CSSSupportsRule':
        if (!supports((parent as CSSSupportsRule).conditionText)) return 'off';
        break;
      case 'CSSStyleRule':
      case 'CSSLayerBlockRule':
        break;
      default:
        unknown = true;
    }
  }
  for (let sheet = rule.parentStyleSheet; sheet; sheet = sheet.parentStyleSheet) {
    const text = sheet.media?.mediaText;
    if (text && !media(text)) return 'off';
  }
  return unknown ? 'unknown' : 'on';
}

/**
 * The selectors a rule is written under, outermost first. A style rule's own is the last one;
 * declarations written inside a nested at-rule have only the rules around them
 */
export function selectorsOf(rule: CSSRule): string[] {
  const chain: string[] = [];
  for (let node: CSSRule | null = rule; node; node = node.parentRule) {
    if (node instanceof CSSStyleRule) chain.unshift(node.selectorText);
  }
  return chain;
}

/**
 * Calls `onHit` for each style rule that `wants` and that applies to a descendant of `root` (the
 * root itself is the page's frame around the story, not part of it). Rules of the page's sheets
 * and, with `edits`, of the addon's own overrides. Rules that can only match in a state (`:hover`)
 * or on a pseudo-element are looked at as the element they are about. Time is checked between
 * rules
 */
export function scanRules(
  root: Element,
  onHit: (hit: RuleHit) => void,
  options: {
    wants?: (rule: StyledRule) => boolean;
    budgetMs: number;
    edits?: boolean;
    /** What the story drew beside its root (a dialog, a menu): each is an element a rule may be about, and so is what is inside it */
    beside?: readonly Element[];
  },
): RuleScan {
  const started = performance.now();
  const result: RuleScan = { hits: 0, notEvaluated: 0, truncated: false, unreadable: 0 };
  const mediaCache = new Map<string, boolean>();
  const media = (text: string) => {
    let known = mediaCache.get(text);
    if (known === undefined) {
      try {
        known = window.matchMedia(text).matches;
      } catch {
        known = false;
      }
      mediaCache.set(text, known);
    }
    return known;
  };
  const supports = (text: string) => {
    try {
      return CSS.supports(text);
    } catch {
      return false;
    }
  };

  const look = (rule: StyledRule) => {
    if (result.truncated) return;
    if (performance.now() - started > options.budgetMs) {
      result.truncated = true;
      return;
    }
    if (options.wants && !options.wants(rule)) return;
    const activity = activityOf(rule, media, supports);
    if (activity === 'off') return;
    if (activity === 'unknown') {
      result.notEvaluated++;
      return;
    }
    const selector = matchableNested(selectorsOf(rule));
    // A selector too long to be read is not judged
    if (selector === undefined) {
      result.notEvaluated++;
      return;
    }
    let element: Element | null = null;
    try {
      element = root.querySelector(selector);
      for (const top of options.beside ?? []) {
        if (element) break;
        element = top.matches(selector) ? top : top.querySelector(selector);
      }
    } catch {
      // A selector the browser does not take (`:-moz-focusring` in Chromium, a pseudo-class it has never heard of)
      result.notEvaluated++;
      return;
    }
    if (!element) return;
    result.hits++;
    onHit({ rule, element, group: isEditsSheet(rule) ? 'edits' : 'sheets' });
  };

  const { unreadable } = walkStyleSheets(
    {
      style: (rule) => look(rule),
      // Other rules that have a `style` are not style: a keyframe, `@font-face`, `@page`
      declarations: (_style, _selector, _context, rule) => {
        if (rule.constructor.name === 'CSSNestedDeclarations') look(rule as StyledRule);
      },
    },
    { edits: options.edits === true },
  );
  result.unreadable = unreadable;
  return result;
}
