import { MAX_EXPORT_HTML } from '../shared/protocol.ts';

// The markup of what a story renders now, for "Copy as HTML". It is the DOM the page has, so it
// has what the editor changed (classes, text, what a design page renders) and nothing the editor
// added for itself. It is not a snapshot of the page's styles: those are in its stylesheets.

const MARK = /^data-se-/;
const MAX_EXPORT_ELEMENTS = 20_000;

/** The HTML inside `root` without the editor's marks and elements, or why there is none */
export function htmlOf(root: Element): { html: string } | { error: string } {
  // A component that has not loaded, or failed, is drawn as a placeholder with its story id or its
  // error: that is not the page, and it is not copied as if it were
  if (root.querySelector('[data-se-placeholder]')) {
    return {
      error: 'A component on the page has not loaded or has failed: copy again when it shows',
    };
  }
  // The work is cloning and reading the whole page, so the size is checked before it starts
  if (root.getElementsByTagName('*').length > MAX_EXPORT_ELEMENTS) {
    return { error: `The page is too large to copy (over ${MAX_EXPORT_ELEMENTS} elements)` };
  }
  const copy = root.cloneNode(true) as Element;
  for (const element of copy.querySelectorAll('[data-se-ui]')) element.remove();
  for (const element of copy.querySelectorAll('*')) {
    for (const name of element.getAttributeNames()) {
      if (MARK.test(name)) element.removeAttribute(name);
    }
  }
  const html = copy.innerHTML;
  if (html.length > MAX_EXPORT_HTML) {
    return { error: `The page is too large to copy (over ${MAX_EXPORT_HTML} characters)` };
  }
  return { html };
}
