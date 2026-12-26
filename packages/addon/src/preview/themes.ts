import { finishThemes, type Theme, themeKey, themesInSelector } from '../shared/themes.ts';
import { walkStyleSheets } from './stylesheets.ts';

// The themes the page's style sheets define (feature `themeMatrix`): a rule on a lone class or a
// lone attribute value that sets `color-scheme` or a set of custom properties, such as
// `[data-theme="dark"] { --color-surface: … }` or `.dark { … }`.

/** Distinct themes kept: a generated sheet with a name per rule does not grow the map without bound */
const MAX_KEPT = 2000;
/** Custom properties that make a rule a theme's (a theme sets a palette, a component sets one or two) */
const MIN_CUSTOM_PROPERTIES = 3;
/** Declarations looked at in one rule */
const MAX_DECLARATIONS = 400;

/** Whether a rule sets `color-scheme` or a palette */
function setsALook(style: CSSStyleDeclaration): boolean {
  let custom = 0;
  for (let i = 0; i < Math.min(style.length, MAX_DECLARATIONS); i++) {
    const name = style[i] ?? '';
    if (name === 'color-scheme') return true;
    if (name.startsWith('--') && ++custom >= MIN_CUSTOM_PROPERTIES) return true;
  }
  return false;
}

export function collectThemes(): { themes: Theme[]; preferenceRules: number; unreadable: number } {
  const found = new Map<string, Theme>();
  let preferenceRules = 0;
  const { unreadable } = walkStyleSheets({
    style: (rule, context, parent) => {
      // Rules that wait for the system's color scheme cannot be shown in a frame: counted, not listed
      if (context.some((head) => head.includes('prefers-color-scheme'))) {
        preferenceRules++;
        return;
      }
      if (parent) return;
      // A rule that lists several names (`.dark, .dark-theme`) is one theme, called by the first
      const [name] = themesInSelector(rule.selectorText);
      if (!name || !setsALook(rule.style)) return;
      const key = themeKey(name);
      const theme = found.get(key);
      if (theme) theme.count++;
      else if (found.size < MAX_KEPT) found.set(key, { ...name, count: 1 });
    },
  });
  return { themes: finishThemes(found.values()), preferenceRules, unreadable };
}
