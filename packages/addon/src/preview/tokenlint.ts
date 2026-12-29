import {
  createTally,
  type Group,
  isLintType,
  judgeDeclaration,
  judgeToken,
  type Longhand,
  lintTypeOf,
  type LintType,
  PROXY_PROPERTY,
  splitDeclarations,
  type TokenIndex,
  type TokenLintReport,
} from '../shared/tokenlint.ts';
import type { Mount } from './apply.ts';
import { targetFor } from './describe.ts';
import { isBesideRoot } from './portals.ts';
import { scanRules, type StyledRule } from './rules.ts';
import { collectTokens, tokenScope } from './tokens.ts';

/**
 * How long each part of a scan may take, so that a page with a great many rules or tokens cannot
 * hold the preview for long: reading the tokens, then the style rules, then the `style` attributes.
 * The time is looked at between two units of work, so a scan can run over by one of them
 */
const TOKEN_BUDGET_MS = 800;
const RULE_BUDGET_MS = 1200;
const INLINE_BUDGET_MS = 500;
/** Elements with a `style` attribute that are read in one scan */
const MAX_INLINE = 3000;
/** Computed forms and expansions that are kept while a scan runs */
const MAX_CACHE = 20_000;
/**
 * The color of the scratch element. A shadow with no color of its own is drawn in the color of the
 * element it is used on, which is not known here: where a value computes to this color, it
 * depends on where it is used (as `currentcolor` does) and is left out, instead of being taken for
 * a black shadow because the page's text happens to be black
 */
const INHERITED_COLOR = 'rgb(7, 3, 5)';

/** Names that one token value is listed under, at most (a design system repeats a value under many names) */
const MAX_NAMES = 8;

/**
 * Reads which values of a story are written as design tokens and which are written out, and
 * which of the written-out ones are the value of a token. Everything is read from the page:
 * the declarations of the style rules that apply to the story and the `style` attributes of its
 * elements (and the overrides the addon keeps, as a group of their own).
 *
 * A scratch element finds out what a value computes to. Its style is changed once for every
 * token and every value, which the page's own observers must not take for the page changing (they
 * are told after the fact, when the element has gone and "is it inside the editor's UI?" can no
 * longer be answered), so it lives in a shadow tree, which an observer of the page does not see
 * into. The page's rules do not apply inside one either, so a page with tens of thousands of rules
 * does not make every computed style slow. A second element, never attached to the page, lets the
 * browser expand a shorthand into its longhands.
 */
export function scanTokenLint(storyId: string, mount: Mount, host: Element): TokenLintReport {
  // What the story drew beside its root (a dialog, a popover, a menu): read before the editor's own element is put in
  const beside = [...document.body.children].filter((child) => isBesideRoot(child, mount.root));
  const scratch = document.createElement('se-scratch');
  const compute = document.createElement('span');
  compute.style.display = 'none';
  // The color is on the element around it: a value of the `color` type is tried on `compute` itself
  const around = document.createElement('span');
  around.style.color = INHERITED_COLOR;
  around.append(compute);
  scratch.attachShadow({ mode: 'closed' }).append(around);
  host.append(scratch);
  try {
    return scan(storyId, mount, beside, compute, document.createElement('span'));
  } finally {
    scratch.remove();
  }
}

function scan(
  storyId: string,
  mount: Mount,
  beside: readonly Element[],
  compute: HTMLElement,
  expander: HTMLElement,
): TokenLintReport {
  // What a value computes to. Two spellings of one value have one computed form, and a value the
  // property does not take has none (`CSS.supports` tells it from a valid one that computes to the
  // initial value)
  const computed = new Map<string, string | undefined>();
  const normalize = (type: LintType, value: string) => {
    const key = `${type}\0${value}`;
    if (computed.has(key)) return computed.get(key);
    const property = PROXY_PROPERTY[type];
    let result: string | undefined;
    try {
      if (CSS.supports(property, value)) {
        compute.style.setProperty(property, value, 'important');
        result = getComputedStyle(compute).getPropertyValue(property).trim() || undefined;
        if (result?.includes(INHERITED_COLOR)) result = undefined;
        compute.style.removeProperty(property);
      }
    } catch {
      result = undefined;
    }
    if (computed.size < MAX_CACHE) computed.set(key, result);
    return result;
  };

  // The tokens, read where the story is rendered (a design system may declare them on a theme
  // element and not on the root) and not cut: the catalog clips a long value
  const index = new Map<LintType, Map<string, string[]>>();
  let tokens = 0;
  let tokensSkipped = 0;
  const catalog = collectTokens();
  const values = getComputedStyle(tokenScope().at(-1)!);
  const tokensStarted = performance.now();
  // The catalog stops at 3,000 tokens: the ones after them are not compared
  let truncated = catalog.truncated;
  for (const token of catalog.tokens) {
    if (performance.now() - tokensStarted > TOKEN_BUDGET_MS) {
      truncated = true;
      break;
    }
    if (!isLintType(token.type)) continue;
    const literal = values.getPropertyValue(token.name).trim();
    const kind = literal ? judgeToken(token.type, literal) : 'ignore';
    if (kind === 'ignore') continue;
    const form = kind === 'raw' ? normalize(token.type, literal) : undefined;
    if (form === undefined) {
      tokensSkipped++;
      continue;
    }
    tokens++;
    let byForm = index.get(token.type);
    if (!byForm) index.set(token.type, (byForm = new Map()));
    const names = byForm.get(form);
    if (!names) byForm.set(form, [token.name]);
    else if (names.length < MAX_NAMES) names.push(token.name);
  }
  const tokenIndex: TokenIndex = index;

  // What the browser expands a declaration to: the longhands that it sets. A shorthand with a
  // `var()` in it expands to longhands with no value, which still says what it sets
  const expansions = new Map<string, Longhand[]>();
  const expand = (name: string, value: string): Longhand[] => {
    const key = `${name}\0${value}`;
    const known = expansions.get(key);
    if (known) return known;
    const longhands: Longhand[] = [];
    try {
      expander.style.cssText = 'display: none';
      expander.style.setProperty(name, value);
      for (let i = 0; i < expander.style.length; i++) {
        const property = expander.style[i]!;
        if (lintTypeOf(property)) {
          longhands.push({ property, value: expander.style.getPropertyValue(property) });
        }
      }
    } catch {
      // A property or a value the browser would not take
    }
    if (expansions.size < MAX_CACHE) expansions.set(key, longhands);
    return longhands;
  };

  const tally = createTally<Element>();
  const block = (group: Group, cssText: string, element: Element) => {
    for (const declaration of splitDeclarations(cssText)) {
      const longhands = expand(declaration.name, declaration.value);
      if (longhands.length === 0) continue;
      tally.add(
        group,
        judgeDeclaration(declaration.value, longhands, normalize, tokenIndex),
        element,
      );
    }
  };

  // A rule is worth looking at when it sets something that a token could stand for
  const sets = (rule: StyledRule) => {
    for (let i = 0; i < rule.style.length; i++) if (lintTypeOf(rule.style[i])) return true;
    return false;
  };
  const rules = scanRules(
    mount.root,
    ({ rule, element, group }) => block(group, rule.style.cssText, element),
    { wants: sets, budgetMs: RULE_BUDGET_MS, edits: true, beside },
  );

  truncated ||= rules.truncated;
  const styled = [
    ...mount.root.querySelectorAll('[style]'),
    ...beside.flatMap((top) => [
      ...(top.hasAttribute('style') ? [top] : []),
      ...top.querySelectorAll('[style]'),
    ]),
  ];
  const inlineStarted = performance.now();
  for (let i = 0; i < Math.min(styled.length, MAX_INLINE); i++) {
    if (performance.now() - inlineStarted > INLINE_BUDGET_MS) {
      truncated = true;
      break;
    }
    const element = styled[i]!;
    if (element instanceof HTMLElement || element instanceof SVGElement) {
      block('inline', element.style.cssText, element);
    }
  }
  if (styled.length > MAX_INLINE) truncated = true;

  const { findings, findingCount, dropped } = tally.finish((element) => targetFor(element, mount));
  return {
    storyId,
    sheets: tally.coverage.sheets,
    inline: tally.coverage.inline,
    edits: tally.coverage.edits,
    findings,
    findingCount,
    rules: rules.hits,
    notEvaluated: rules.notEvaluated,
    tokens,
    tokensSkipped,
    unreadable: rules.unreadable,
    truncated: truncated || dropped,
  };
}
