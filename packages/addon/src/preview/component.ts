import { type ComponentClip, splitProps } from '../shared/component.ts';
import { SOURCE_ATTR } from '../shared/protocol.ts';

// Finds the React component that renders a DOM element, from React's internal fiber tree.
// These internals are not a public API, so everything here fails soft: when anything is not
// as expected the answer is "no component", never an exception.

interface Fiber {
  tag: number;
  type: unknown;
  return: Fiber | null;
  child: Fiber | null;
  alternate: Fiber | null;
  memoizedProps: unknown;
  stateNode: unknown;
  /** Development builds only: the component whose render created this element */
  _debugOwner?: unknown;
}

const HOST_COMPONENT = 5;
// FunctionComponent, ClassComponent, ForwardRef, MemoComponent, SimpleMemoComponent
const COMPONENT_TAGS = new Set([0, 1, 11, 14, 15]);
const STORY_FILE = /\.(stories|story)\.[cm]?[jt]sx?$/;

function fiberOf(element: Element): Fiber | undefined {
  const key = Object.keys(element).find((name) => name.startsWith('__reactFiber$'));
  return key ? ((element as unknown as Record<string, Fiber>)[key] ?? undefined) : undefined;
}

/** The name a component is known by: its function name, `displayName`, or the wrapped function's */
function nameOf(type: unknown, depth = 0): string | undefined {
  if (typeof type === 'function') {
    const named = type as { displayName?: unknown; name?: unknown };
    const name = named.displayName ?? named.name;
    return typeof name === 'string' && name ? name : undefined;
  }
  if (!type || typeof type !== 'object' || depth > 3) return undefined;
  const wrapper = type as { displayName?: unknown; render?: unknown; type?: unknown };
  if (typeof wrapper.displayName === 'string' && wrapper.displayName) return wrapper.displayName;
  return nameOf(wrapper.render ?? wrapper.type, depth + 1);
}

/** The first DOM element the component renders */
function firstHost(fiber: Fiber): Fiber | undefined {
  for (let current = fiber.child; current; current = current.child) {
    if (current.tag === HOST_COMPONENT && current.stateNode instanceof Element) return current;
  }
  return undefined;
}

/**
 * Whether `component` itself created the element of `host`. The source position stamped on the
 * element is then a position in the component's own file. When React does not say who created it
 * (no `_debugOwner`), give the benefit of the doubt.
 */
function createdBy(host: Fiber, component: Fiber) {
  const owner = host._debugOwner;
  return owner === undefined || owner === component || owner === component.alternate;
}

/**
 * The nearest component above `element` in the React tree: the one whose output contains the
 * element, even when another component wrote the element (an `h2` that `ProfileCard` passes to
 * `Card` as children gives `Card`; select a parent to reach `ProfileCard`).
 *
 * The search stops, rather than moving on to a component further up, at anything that cannot be
 * pasted somewhere else: a component without a usable name (an anonymous `memo`), one that is
 * not written in the project (no source position, or one that belongs to another component, as
 * with Storybook's own wrappers), and a story's own render function.
 */
export function describeComponent(element: Element): ComponentClip | undefined {
  try {
    for (let fiber = fiberOf(element)?.return; fiber; fiber = fiber.return) {
      if (!COMPONENT_TAGS.has(fiber.tag)) continue;
      const name = nameOf(fiber.type);
      if (!name || !/^[A-Z]/.test(name)) return undefined;

      const host = firstHost(fiber);
      if (!host || !createdBy(host, fiber)) return undefined;
      const location = (host.stateNode as Element).getAttribute(SOURCE_ATTR);
      const file = location?.replace(/:\d+:\d+$/, '');
      if (!file || STORY_FILE.test(file)) return undefined;

      const { props, omitted } = splitProps(fiber.memoizedProps);
      return { name, file, props, omitted };
    }
  } catch {
    // Not a React tree, or React changed its internals
  }
  return undefined;
}
