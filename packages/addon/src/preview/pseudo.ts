import { FORCE_ATTR, forceSelector, INHERITED_STATES, type PseudoState } from '../shared/pseudo.ts';
import { onStylesChanged, ownRules, walkStyleSheets } from './stylesheets.ts';

// Forcing `:hover`, `:focus`, … on an element (feature `pseudoStates`).
//
// The page cannot be told that an element is hovered, so the rules that carry the state are copied
// with the state rewritten as "or the element has the mark" (`shared/pseudo.ts`), and the mark is
// put on the element. The copy is inserted RIGHT AFTER the rule it came from, in the same sheet,
// `@layer`, `@media` or nesting rule: the cascade then is the one a real hover has. (A sheet of our
// own at the end of the head would let a forced `:hover` win over a later rule of the same
// specificity that a real one loses to.) The copies are taken out again when nothing is forced.
//
// This writes into the page's own sheets, so what it does is kept small: only rules that carry a
// state that is forced are copied, at most `MAX_CLONES`, and the walks of the catalogs skip them.

const MAX_CLONES = 1000;
/** Rules looked at inside the copies of one forced state, a bound for a sheet that nests deeply or widely */
const MAX_NESTED = 5000;

interface Clone {
  owner: CSSStyleSheet | CSSGroupingRule;
  rule: CSSRule;
}

const indexIn = (owner: Clone['owner'], rule: CSSRule) =>
  Array.prototype.indexOf.call(owner.cssRules, rule) as number;

export function createPseudoForcer() {
  let clones: Clone[] = [];
  /** The states the copies are for, as a key; '' when there are none */
  let cloned = '';
  let watching = false;
  /** The sheets changed since the copies were made */
  let stale = false;
  let target: Element | undefined;
  let states: PseudoState[] = [];
  let marked = new Map<Element, string>();

  const removeClones = () => {
    for (const { owner, rule } of clones) {
      const index = indexIn(owner, rule);
      // A sheet that was replaced (HMR) took its copies with it
      if (index >= 0) {
        try {
          owner.deleteRule(index);
        } catch {
          // a sheet that cannot be changed any more keeps a copy that matches nothing
        }
      }
    }
    clones = [];
    cloned = '';
  };

  /**
   * A copy holds the rules nested in its original as they were. A nested rule that carries a state
   * (`.a { &:hover { &:focus { … } } }`) is rewritten inside the copy, so that a forced `:hover` and
   * a forced `:focus` meet there: the copy of the inner rule that sits in the original needs the
   * real `:hover`. The rules in a copy are ours to change
   */
  const rewriteNested = (copy: CSSRule) => {
    let budget = MAX_NESTED;
    const visit = (rules: CSSRuleList | undefined) => {
      if (!rules) return;
      for (const rule of Array.from(rules)) {
        if (budget-- <= 0) return;
        if (rule instanceof CSSStyleRule) {
          try {
            const selector = forceSelector(rule.selectorText, states);
            if (selector) rule.selectorText = selector;
          } catch {
            // a selector the browser will not take is left as it was
          }
        }
        visit((rule as CSSGroupingRule).cssRules);
      }
    };
    visit((copy as CSSGroupingRule).cssRules);
  };

  const makeClones = () => {
    const wanted: { rule: CSSStyleRule; selector: string }[] = [];
    walkStyleSheets({
      style(rule) {
        if (wanted.length >= MAX_CLONES) return;
        let selector: string | undefined;
        try {
          selector = forceSelector(rule.selectorText, states);
        } catch {
          return;
        }
        if (selector && rule.cssText.startsWith(rule.selectorText)) wanted.push({ rule, selector });
      },
    });
    for (const { rule, selector } of wanted) {
      const owner = (rule.parentRule ?? rule.parentStyleSheet) as Clone['owner'] | null;
      const index = owner ? indexIn(owner, rule) : -1;
      if (!owner || index < 0) continue;
      try {
        owner.insertRule(selector + rule.cssText.slice(rule.selectorText.length), index + 1);
        const copy = owner.cssRules[index + 1];
        if (!copy) continue;
        ownRules.add(copy);
        clones.push({ owner, rule: copy });
        rewriteNested(copy);
      } catch {
        // A rule the browser will not take (a selector it reads differently) is left out
      }
    }
    cloned = states.join(' ');
    stale = false;
  };

  const syncClones = () => {
    const key = states.join(' ');
    if (key === cloned && !stale) return;
    removeClones();
    if (states.length > 0) makeClones();
    else stale = false;
  };

  /** The mark goes on the element, and on its ancestors for the states an element has when something in it has them */
  const syncMarks = () => {
    const next = new Map<Element, string>();
    if (target && states.length > 0) {
      next.set(target, states.join(' '));
      const inherited = states.filter((state) => INHERITED_STATES.includes(state));
      if (inherited.length > 0) {
        for (let up = target.parentElement; up; up = up.parentElement) {
          next.set(up, inherited.join(' '));
        }
      }
    }
    for (const element of marked.keys())
      if (!next.has(element)) element.removeAttribute(FORCE_ATTR);
    for (const [element, value] of next) {
      if (element.getAttribute(FORCE_ATTR) !== value) element.setAttribute(FORCE_ATTR, value);
    }
    marked = next;
  };

  /**
   * Makes `element` look as if it were in `next`, and nothing else. The same call again (after a
   * render, after the sheets changed) is cheap, and puts back what a re-render took away.
   */
  const force = (element: Element | undefined, next: PseudoState[]) => {
    target = element;
    states = element ? next : [];
    if (states.length > 0 && !watching) {
      watching = true;
      onStylesChanged(() => {
        stale = true;
        if (states.length > 0) syncClones();
      });
    }
    syncClones();
    syncMarks();
  };

  /** The copies are of rules as they are written now: a change in what a rule's text says (the media emulation) makes them old */
  const invalidate = () => {
    stale = true;
  };

  return { force, invalidate };
}

export type PseudoForcer = ReturnType<typeof createPseudoForcer>;
