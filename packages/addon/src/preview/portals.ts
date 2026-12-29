import { UI_ATTR } from './overlay.ts';

const NOT_DRAWN_TAGS = new Set([
  'script',
  'style',
  'noscript',
  'template',
  'head',
  'title',
  'meta',
  'link',
]);

/** What the preview itself puts on the body of the page, which is no part of the story */
export const isPageFurniture = (element: Element) =>
  element.classList.contains('sb-wrapper') ||
  element.id === 'storybook-docs' ||
  element.id === 'storybook-highlights-root';

/**
 * Whether a child of the body is something the story drew beside its root: a dialog, a popover, a
 * menu and a tooltip are drawn there, by a portal. Not the root's own holder, the editor's elements,
 * what is not drawn (a script, a style) and what the preview puts there
 */
export const isBesideRoot = (child: Element, root: Element) =>
  !child.contains(root) &&
  !child.hasAttribute(UI_ATTR) &&
  !NOT_DRAWN_TAGS.has(child.localName) &&
  !isPageFurniture(child);
