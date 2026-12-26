import { type Breakpoint, tallyBreakpoints } from '../shared/viewports.ts';
import { walkStyleSheets } from './stylesheets.ts';

// The breakpoints the page's stylesheets switch at (feature `viewports`): the width conditions of
// its `@media` and `@container` rules, with how many style rules each one holds.

/** Distinct conditions kept: a generated sheet with a condition per rule does not grow the map without bound */
const MAX_CONDITIONS = 5000;

export function collectBreakpoints(): { breakpoints: Breakpoint[]; unreadable: number } {
  const contexts = new Map<string, number>();
  const tally = (context: string[]) => {
    for (const head of context) {
      // `@layer`, `@supports` and the like are no breakpoints and take no room in the map
      if (!head.startsWith('@media ') && !head.startsWith('@container ')) continue;
      if (contexts.has(head) || contexts.size < MAX_CONDITIONS) {
        contexts.set(head, (contexts.get(head) ?? 0) + 1);
      }
    }
  };
  const { unreadable } = walkStyleSheets({
    style: (_rule, context) => tally(context),
    declarations: (_style, _selector, context) => tally(context),
  });
  return { breakpoints: tallyBreakpoints(contexts), unreadable };
}
