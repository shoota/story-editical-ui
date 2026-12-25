import type { ReactNode } from 'react';
import { NODE_ATTR, NODE_STAMP_ATTR } from '../../shared/design.ts';

// A component node renders no element of its own, so the element that stands for it is the first
// one its output contains. `SeNode` marks where a component node starts in React's tree (it
// renders only its children, so it adds nothing to the DOM and the design system's selectors see
// the markup it would have without the editor). After each render `stampNodes` reads the markers
// back out of React's fibers and writes `data-se-node` on those first elements.
//
// The fibers are React internals, so everything here fails soft: a page that cannot be read has
// no stamps, and its nodes are simply not selectable.

export function SeNode(props: { id: string; children?: ReactNode }): ReactNode {
  return props.children ?? null;
}

interface Fiber {
  type: unknown;
  return: Fiber | null;
  memoizedProps: unknown;
}

const fiberKey = (element: Element) =>
  Object.keys(element).find((name) => name.startsWith('__reactFiber$'));

/** The ids of the component nodes whose output contains `element`, nearest first */
function markersAbove(element: Element): string[] {
  const key = fiberKey(element);
  const found: string[] = [];
  let fiber = key ? ((element as unknown as Record<string, Fiber>)[key] ?? null) : null;
  // The chain ends at the top of React's tree, a few dozen steps up
  for (let steps = 0; fiber && steps < 10_000; fiber = fiber.return, steps++) {
    if (fiber.type !== SeNode) continue;
    const id = (fiber.memoizedProps as { id?: unknown } | null)?.id;
    if (typeof id === 'string') found.push(id);
  }
  return found;
}

/**
 * Puts `data-se-node` on the first element of each component node under `root`. Elements that
 * carry their own stamp (the elements of `element` nodes) are left alone. Only attributes that are
 * wrong are written, and attributes are not watched, so this never starts a loop.
 */
export function stampNodes(root: Element) {
  const wanted = new Map<Element, string>();
  const seen = new Set<string>();
  for (const element of root.querySelectorAll('*')) {
    const own = element.hasAttribute(NODE_ATTR) && !element.hasAttribute(NODE_STAMP_ATTR);
    for (const id of markersAbove(element)) {
      // The first element in document order that a marker contains is the marker's element, even
      // when another node (nearer to it) already took that element
      if (seen.has(id)) continue;
      seen.add(id);
      if (!own && !wanted.has(element)) wanted.set(element, id);
    }
  }
  for (const element of root.querySelectorAll(`[${NODE_STAMP_ATTR}]`)) {
    if (wanted.get(element) !== element.getAttribute(NODE_ATTR)) {
      element.removeAttribute(NODE_ATTR);
      element.removeAttribute(NODE_STAMP_ATTR);
    }
  }
  for (const [element, id] of wanted) {
    if (element.getAttribute(NODE_ATTR) !== id) element.setAttribute(NODE_ATTR, id);
    if (!element.hasAttribute(NODE_STAMP_ATTR)) element.setAttribute(NODE_STAMP_ATTR, '');
  }
}
