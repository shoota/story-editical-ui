import { familyOf, isThemeAttribute, isThemeClass, type Theme } from '../shared/themes.ts';

// Puts a theme on the page in a frame of the theme matrix, and keeps it there. The names come from
// the preview, so they have been read again (`parseThemes`) and are held to a short alphabet: they
// are written with `setAttribute` and `classList` and put in a selector only as `[data-x]` or `.x`.

/** After this many corrections the page is let alone: a story that puts its own back every time is not fought */
const MAX_CORRECTIONS = 200;

/**
 * Puts a theme on the page of a frame once the story has rendered, and keeps it there. Where it
 * goes: on `<html>` when `<html>` already holds one of the same family (a `data-theme` that the
 * page sets), else on the first element of the body that does (the wrapper a design system's
 * `Theme` renders with `class="… light"`), else on `<html>`. Its siblings are taken off, so a
 * wrapper that holds `light` and is given `dark` holds only `dark`. Waiting for the story is what
 * tells these apart: before it renders nothing in the body holds a theme yet
 */
export function pinTheme(win: Window, theme: Theme, family: Theme[]): () => void {
  if (theme.kind === 'attribute' ? !isThemeAttribute(theme.name) : !isThemeClass(theme.value)) {
    return () => {};
  }
  const doc = win.document;
  const siblings = family
    .filter((one) => familyOf(one) === familyOf(theme))
    .map((one) => one.value)
    .filter((value) => theme.kind === 'attribute' || isThemeClass(value));
  const selector =
    theme.kind === 'attribute' ? `[${theme.name}]` : siblings.map((value) => `.${value}`).join(',');
  const holds = (element: Element) =>
    theme.kind === 'attribute'
      ? element.hasAttribute(theme.name)
      : siblings.some((value) => element.classList.contains(value));
  let corrections = 0;
  const ensure = () => {
    if (corrections > MAX_CORRECTIONS) return;
    try {
      const root = doc.getElementById('storybook-root');
      if (!root || root.childElementCount === 0) return;
      const html = doc.documentElement;
      const target = holds(html)
        ? html
        : doc.body && holds(doc.body)
          ? doc.body
          : ((selector ? doc.body?.querySelector(selector) : null) ?? html);
      let changed = false;
      if (theme.kind === 'attribute') {
        if (target.getAttribute(theme.name) !== theme.value) {
          target.setAttribute(theme.name, theme.value);
          changed = true;
        }
      } else {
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
      if (changed) corrections++;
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
  return () => observer.disconnect();
}

/** What the story looks like, as one string of numbers: the colors of the page and of its first elements */
export function lookOf(win: Window): { ready: boolean; look: string } {
  const doc = win.document;
  const root = doc.getElementById('storybook-root');
  if (!root || root.childElementCount === 0) return { ready: false, look: '' };
  const parts: string[] = [];
  const add = (element: Element) => {
    const style = win.getComputedStyle(element);
    parts.push(style.color, style.backgroundColor, style.borderTopColor, style.colorScheme);
  };
  add(doc.documentElement);
  add(doc.body);
  let n = 0;
  for (const element of root.querySelectorAll('*')) {
    if (++n > 300) break;
    add(element);
  }
  return { ready: true, look: parts.join('|') };
}
