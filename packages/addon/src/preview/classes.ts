import {
  addClass,
  type ClassCatalog,
  type ClassEntry,
  classesInSelector,
} from '../shared/classes.ts';
import { clip } from '../shared/tokens.ts';
import { onStylesChanged, walkStyleSheets } from './stylesheets.ts';

const collator = new Intl.Collator('en', { numeric: true });
const MAX_SKIPPED_NAMES = 10_000;

/**
 * Finds the classes the page's stylesheets name in their selectors, with how each is used (alone,
 * as a container for descendants, or only together with something else) and a few of the rules
 * that use it. Escapes in a selector are decoded (`md\:flex` is the class `md:flex`); a name that
 * cannot be used even then (a quote, a space, not ASCII) is counted, not listed.
 */
export function collectClasses(): ClassCatalog {
  const entries = new Map<string, ClassEntry>();
  const skipped = new Set<string>();
  let truncated = false;

  const { unreadable } = walkStyleSheets({
    style: (rule, context, parent) => {
      const result = classesInSelector(rule.selectorText, parent !== '');
      // Only the count is used, so a long name is cut: ten thousand of them would be megabytes
      for (const name of result.skipped) {
        if (skipped.size < MAX_SKIPPED_NAMES) skipped.add(name.slice(0, 81));
      }
      if (result.found.length === 0) return;
      const example = {
        selector: clip(rule.selectorText, 120),
        css: clip(rule.style.cssText, 200),
        context,
      };
      for (const found of result.found) if (!addClass(entries, found, example)) truncated = true;
    },
  });

  const classes = [...entries.values()].sort((a, b) => collator.compare(a.name, b.name));
  return { classes, truncated, unreadable, skipped: skipped.size };
}

/**
 * Sends the catalog now, and again whenever the stylesheets change. Identical catalogs are not sent
 * twice. Returns a function that sends it again (without `force`, only when it has changed).
 */
export function watchClasses(emit: (catalog: ClassCatalog) => void) {
  let last = '';
  const send = (force: boolean) => {
    let catalog: ClassCatalog;
    try {
      catalog = collectClasses();
    } catch {
      return; // A stylesheet the browser would not let us walk; try again on the next change
    }
    const serialized = JSON.stringify(catalog);
    if (!force && serialized === last) return;
    last = serialized;
    emit(catalog);
  };
  onStylesChanged(() => send(false));
  send(true);
  return (force = true) => send(force);
}
