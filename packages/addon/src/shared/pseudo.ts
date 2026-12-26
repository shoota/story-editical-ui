// Forcing a pseudo-class state (`:hover`, `:focus`, …) on an element without the pointer or the
// keyboard being there. The page cannot be told that an element is hovered, so the rules that
// would apply are copied with the state rewritten as "this element, or an element that carries the
// mark". The copy sits right after the rule it came from (see `preview/pseudo.ts`), so the cascade
// is the one a real hover would have.

export const PSEUDO_STATES = ['hover', 'focus', 'focus-visible', 'active', 'disabled'] as const;
export type PseudoState = (typeof PSEUDO_STATES)[number];

/** The attribute that carries the forced states of an element, as a list of words */
export const FORCE_ATTR = 'data-se-force';

/** The mark taken out of a piece of HTML (what the page shows is not what the editor put on it) */
export const stripForceMark = (html: string) => html.replace(/ data-se-force="[^"]*"/g, '');

/** The states an element has when something inside it has them (an ancestor of a hovered element is hovered) */
export const INHERITED_STATES: readonly PseudoState[] = ['hover', 'active'];

export const isPseudoState = (value: unknown): value is PseudoState =>
  typeof value === 'string' && (PSEUDO_STATES as readonly string[]).includes(value);

/** The states in what came over the channel: the known names, once each, always in the same order */
export function normalizeStates(input: unknown): PseudoState[] {
  try {
    if (!Array.isArray(input)) return [];
    const seen = new Set<unknown>();
    // Only as many entries as there are states can matter; a longer list is not read to the end
    for (let i = 0; i < Math.min(input.length, 64); i++) seen.add(input[i]);
    return PSEUDO_STATES.filter((state) => seen.has(state));
  } catch {
    return []; // a revoked proxy, a getter that throws
  }
}

/** A selector longer than this is not read (the stylesheet scan reads 2,000 characters at most) */
const MAX_SELECTOR = 2000;
/** What a copy may grow to: every state adds the length of the mark */
const MAX_OUTPUT = 16_000;

const NAME = /^[A-Za-z][A-Za-z0-9_-]*/;

/**
 * The selector of a copy of a rule for the states in `states`, or undefined when the rule has
 * none of them (it needs no copy) or the selector cannot be read safely.
 *
 * Each `:state` becomes `:is(:state, [data-se-force~="state"])`: as specific as the state was, so
 * the rule keeps its place in the cascade, and it matches a real state too, so a forced `:hover`
 * next to a real `:focus` still gets the rule that needs both. A state inside `:not()` is left as
 * it is, because copying cannot make the original rule stop matching; strings, attribute
 * selectors and escapes (`.a\:hover` is a class) are never read as states. A state after a
 * pseudo-element (`::-webkit-scrollbar-thumb:hover`) or inside its parentheses (`::part(x:hover)`)
 * is left as it is too: the mark is on the element, and an attribute selector after a
 * pseudo-element does not match it in Chromium (tried with a scrollbar thumb and a file button),
 * so the copy would do nothing.
 *
 * One pass over the text, nothing is read twice. Only names from `PSEUDO_STATES` are ever written.
 */
export function forceSelector(
  selector: string,
  states: readonly PseudoState[],
): string | undefined {
  const wanted = new Set<string>(states.filter(isPseudoState));
  if (wanted.size === 0 || selector.length > MAX_SELECTOR) return undefined;

  const n = selector.length;
  /**
   * For each open parenthesis: whether the copy leaves what is inside alone (`:not(`, or the
   * parentheses of a pseudo-element), and whether a pseudo-element came before it in its compound
   */
  const stack: { leave: boolean; outer: boolean }[] = [];
  let out = '';
  let changed = false;
  /** The name just read was `not` or a pseudo-element: the parenthesis that follows is left alone */
  let afterNot = false;
  /** A pseudo-element came before in this compound: a state after it cannot be forced */
  let afterElement = false;
  let i = 0;

  const copyString = (quote: string) => {
    out += quote;
    i++;
    while (i < n && selector[i] !== quote) {
      if (selector[i] === '\\' && i + 1 < n) out += selector[i++]!;
      out += selector[i++]!;
    }
    if (i < n) out += selector[i++]!;
  };

  while (i < n) {
    const char = selector[i]!;
    const notHere = afterNot;
    afterNot = false;
    if (char === '\\') {
      // An escaped character is a character, whatever it is (`\:` is a colon in a class name)
      out += char;
      i++;
      if (i < n) out += selector[i++]!;
    } else if (char === '"' || char === "'") {
      copyString(char);
    } else if (char === '[') {
      // An attribute selector: its value may hold anything
      out += char;
      i++;
      while (i < n && selector[i] !== ']') {
        if (selector[i] === '"' || selector[i] === "'") copyString(selector[i]!);
        else if (selector[i] === '\\' && i + 1 < n) out += selector[i++]! + selector[i++]!;
        else out += selector[i++]!;
      }
      if (i < n) out += selector[i++]!;
    } else if (char === '(') {
      stack.push({
        leave: notHere || stack[stack.length - 1]?.leave === true,
        outer: afterElement,
      });
      afterElement = false;
      out += char;
      i++;
    } else if (char === ')') {
      afterElement = stack.pop()?.outer ?? false;
      out += char;
      i++;
    } else if (char === ',' || char === '>' || char === '+' || char === '~' || /\s/.test(char)) {
      // A new compound starts
      afterElement = false;
      out += char;
      i++;
    } else if (char === ':') {
      if (selector[i + 1] === ':') {
        // A pseudo-element: its name is not a state, even if it looks like one
        const name = NAME.exec(selector.slice(i + 2))?.[0] ?? '';
        out += `::${name}`;
        i += 2 + name.length;
        afterElement = true;
        afterNot = true;
        continue;
      }
      const name = NAME.exec(selector.slice(i + 1))?.[0] ?? '';
      const lower = name.toLowerCase();
      const inNot = stack[stack.length - 1]?.leave === true;
      // `:hover(` is not the state, and a state that continues as `hover-x` is another name
      if (wanted.has(lower) && !inNot && !afterElement && selector[i + 1 + name.length] !== '(') {
        out += `:is(:${lower}, [${FORCE_ATTR}~="${lower}"])`;
        changed = true;
      } else {
        out += `:${name}`;
      }
      afterNot = lower === 'not';
      i += 1 + name.length;
    } else {
      out += char;
      i++;
    }
    if (out.length > MAX_OUTPUT) return undefined;
  }
  return changed ? out : undefined;
}
