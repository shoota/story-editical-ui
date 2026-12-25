import { isNodeId, NODE_ATTR } from '../../shared/design.ts';

/**
 * The design page node an element belongs to: the element itself or the nearest one above it that
 * a node stands for (undefined on a page that is not a design page, and for the story's root)
 */
export function nodeOf(element: Element, root: Element) {
  for (let node: Element | null = element; node && node !== root; node = node.parentElement) {
    const id = node.getAttribute(NODE_ATTR);
    if (isNodeId(id)) return id;
  }
  return undefined;
}
