import { familyOf, isThemeAttribute, isThemeClass, type Theme } from '../shared/themes.ts';

// Puts a theme on the page in a frame of the theme matrix, and keeps it there. The names come from
// the preview, so they have been read again (`parseThemes`) and are held to a short alphabet: they
// are written with `setAttribute` and `classList` and put in a selector only as `[data-x]` or `.x`.

/**
 * More corrections than this in `BURST_MS` and the page is let alone: a story that puts its own
 * value back every time is not fought for ever. A story that re-renders now and then, and sets
 * its own value each time, is never near it
 */
const MAX_BURST = 200;
const BURST_MS = 2000;
/** A story that renders only into a portal leaves `#storybook-root` empty: this long after the page began, it counts as rendered */
const GRACE_MS = 4000;
/** Elements whose colors tell one look from another */
const LOOK_ELEMENTS = 300;

/** Whether the story has rendered: something is in its root, or a portal-only story has had its time */
function isRendered(win: Window): boolean {
  const doc = win.document;
  const root = doc.getElementById('storybook-root');
  if (root && root.childElementCount > 0) return true;
  let age = 0;
  try {
    age = win.performance.now();
  } catch {
    // A window that cannot say how old it is is old enough
    age = GRACE_MS;
  }
  return doc.readyState === 'complete' && age >= GRACE_MS;
}

export interface Pin {
  stop: () => void;
  /** Whether the theme has been put on the page since the story rendered */
  applied: () => boolean;
}

/**
 * Puts a theme on the page of a frame once the story has rendered, and keeps it there. A theme
 * written for an element (`html.dark`, `body.dark`, `:root[data-theme=dark]`) goes on that element,
 * as the page's own rule would need. Any other goes on every element of the page that holds one of
 * its family, and on `<html>` when none does: a wrapper a design system's `Theme` renders with
 * `class="… light"` is the nearer holder, and a theme put on `<html>` alone would not reach it.
 * Its siblings are taken off, so a wrapper that holds `light` and is given `dark` holds only
 * `dark`. Every change to the page is looked at again, so a holder that comes in later (a
 * wrapper mounted after an effect) is switched too
 */
export function pinTheme(win: Window, theme: Theme, family: Theme[]): Pin {
  const none: Pin = { stop: () => {}, applied: () => false };
  if (theme.kind === 'attribute' ? !isThemeAttribute(theme.name) : !isThemeClass(theme.value)) {
    return none;
  }
  const doc = win.document;
  const siblings = family
    .filter((one) => familyOf(one) === familyOf(theme))
    .map((one) => one.value)
    .filter((value) => theme.kind === 'attribute' || isThemeClass(value));
  const selector =
    theme.kind === 'attribute' ? `[${theme.name}]` : siblings.map((value) => `.${value}`).join(',');
  const targets = (): Element[] => {
    if (theme.host === 'body') return doc.body ? [doc.body] : [];
    if (theme.host === 'html' || theme.host === 'root') return [doc.documentElement];
    const holders = selector ? [...doc.querySelectorAll(selector)] : [];
    return holders.length > 0 ? holders : [doc.documentElement];
  };
  let applied = false;
  let gaveUp = false;
  let burst = 0;
  let burstFrom = performance.now();
  const ensure = () => {
    if (gaveUp) return;
    try {
      if (!isRendered(win)) return;
      let changed = false;
      for (const target of targets()) {
        if (theme.kind === 'attribute') {
          if (target.getAttribute(theme.name) !== theme.value) {
            target.setAttribute(theme.name, theme.value);
            changed = true;
          }
          continue;
        }
        for (const value of siblings) {
          if (value !== theme.value && target.classList.contains(value)) {
            target.classList.remove(value);
            changed = true;
          }
        }
        if (!target.classList.contains(theme.value)) {
          target.classList.add(theme.value);
          changed = true;
        }
      }
      applied = true;
      if (!changed) return;
      const now = performance.now();
      if (now - burstFrom > BURST_MS) {
        burstFrom = now;
        burst = 0;
      }
      if (++burst > MAX_BURST) gaveUp = true;
    } catch {
      // A page that cannot be written to keeps what it has
    }
  };
  ensure();
  // The manager's own observer, not the frame's: nothing of the page is called to watch the page
  const observer = new MutationObserver(ensure);
  observer.observe(doc, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: [theme.kind === 'class' ? 'class' : theme.name],
  });
  // A portal-only story changes nothing in the root, and may change nothing at all after it loads
  let age = 0;
  try {
    age = win.performance.now();
  } catch {
    // Treated as new, then: looked at again after the grace period
  }
  const timer = setTimeout(ensure, Math.max(0, GRACE_MS - age) + 100);
  return {
    stop: () => {
      observer.disconnect();
      clearTimeout(timer);
    },
    applied: () => applied,
  };
}

/** What the story looks like, as one string of numbers: the colors of the page and of its first elements */
export function lookOf(win: Window): { ready: boolean; look: string } {
  if (!isRendered(win)) return { ready: false, look: '' };
  const doc = win.document;
  const parts: string[] = [];
  const add = (element: Element) => {
    const style = win.getComputedStyle(element);
    parts.push(style.color, style.backgroundColor, style.borderTopColor, style.colorScheme);
  };
  add(doc.documentElement);
  // The body, not only the story's root: a dialog or a popover renders into the body
  if (doc.body) {
    add(doc.body);
    let n = 0;
    for (const element of doc.body.querySelectorAll('*')) {
      if (++n > LOOK_ELEMENTS) break;
      add(element);
    }
  }
  return { ready: true, look: parts.join('|') };
}
