import type { Channel } from 'storybook/internal/channels';
import {
  HOLDS_ATTR,
  isNodeId,
  isVoidTag,
  NODE_ATTR,
  NODE_STAMP_ATTR,
} from '../../shared/design.ts';
import { EVENTS, type DesignMove } from '../../shared/protocol.ts';
import { isOwnUi, UI_ATTR } from '../overlay.ts';
import { isDesignRoot } from './render.ts';

// Dragging a node on the canvas (roadmap M4). The drag only decides where the node should go and
// says so to the manager (`DESIGN_MOVE`, as ids and a position); the manager changes the document,
// and the page renders again. Nothing here moves the story's DOM, and a drag that is cancelled or
// refused leaves nothing behind but the line it drew.

/** How far the pointer must go before a press becomes a drag, so that a click still selects */
const THRESHOLD = 4;

type Position = DesignMove['position'];

interface Host {
  channel: Channel;
  isEditing: () => boolean;
  /** The canvas of the story that is shown, if there is one */
  canvas: () => { storyId: string; root: Element } | undefined;
  /** Whether something else (a resize, a text edit) is in progress */
  busy: () => boolean;
  /** Tells the editor a drag is on (so it stops hovering) and how to stop it; undefined when it ends */
  setGesture: (cancel: (() => void) | undefined) => void;
}

/** The nearest element above `target`, or `target`, that stands for a node of the page */
const nodeElement = (target: Element, root: Element) => {
  for (let el: Element | null = target; el && el !== root; el = el.parentElement) {
    if (isNodeId(el.getAttribute(NODE_ATTR))) return el;
  }
  return undefined;
};

/**
 * An element node (not a component) that is not void can hold other nodes, and so can the element
 * of a custom element node, which the page marks
 */
const holdsNodes = (el: Element) =>
  el.hasAttribute(HOLDS_ATTR) || (!el.hasAttribute(NODE_STAMP_ATTR) && !isVoidTag(el.localName));

/**
 * How the node's siblings run: side by side (`x`) or one under the other (`y`), and whether the
 * later ones are drawn first (`row-reverse`, `column-reverse`, a right-to-left row), so that "before"
 * in the document is on the far side of the box
 */
const flow = (el: Element): { axis: 'x' | 'y'; reversed: boolean } => {
  const parent = el.parentElement;
  if (!parent) return { axis: 'y', reversed: false };
  const style = getComputedStyle(parent);
  if (/flex/.test(style.display)) {
    const direction = style.flexDirection;
    if (direction.startsWith('row')) {
      return { axis: 'x', reversed: direction.endsWith('reverse') !== (style.direction === 'rtl') };
    }
    if (direction === 'column-reverse') return { axis: 'y', reversed: true };
  }
  return { axis: 'y', reversed: false };
};

interface Drop {
  id: string;
  position: Position;
  rect: DOMRect;
  axis: 'x' | 'y';
  /** The document's "before" is drawn on the far side (right or bottom) of the box */
  reversed: boolean;
}

/** What the pointer is over: the node under it that is not the dragged one or inside it */
function dropAt(x: number, y: number, root: Element, dragged: Element): Drop | undefined {
  for (const hit of document.elementsFromPoint(x, y)) {
    if (isOwnUi(hit) || !root.contains(hit) || hit === root) continue;
    const el = nodeElement(hit, root);
    if (!el) continue;
    // Over the dragged node itself (or what is in it) there is nowhere to go: going on to what is
    // under it would be its parent, and letting go where the press began would move it out
    if (dragged.contains(el)) return undefined;
    const id = el.getAttribute(NODE_ATTR)!;
    const rect = el.getBoundingClientRect();
    const { axis, reversed } = flow(el);
    const seen =
      axis === 'x'
        ? (x - rect.left) / Math.max(rect.width, 1)
        : (y - rect.top) / Math.max(rect.height, 1);
    const at = reversed ? 1 - seen : seen;
    // The edges are "before" and "after"; the middle of a container is "inside" it
    const position: Position = holdsNodes(el)
      ? at < 0.25
        ? 'before'
        : at > 0.75
          ? 'after'
          : 'inside'
      : at < 0.5
        ? 'before'
        : 'after';
    return { id, position, rect, axis, reversed };
  }
  return undefined;
}

function createLine() {
  let line: HTMLElement | undefined;
  return {
    show(drop: Drop) {
      if (!line) {
        line = document.createElement('div');
        line.setAttribute(UI_ATTR, '');
        line.setAttribute('data-se-drop', '');
        line.style.cssText =
          'position:fixed;z-index:2147483647;pointer-events:none;box-sizing:border-box;';
        // Next to the editor's own overlay, not in the body: the story's CSS sees no new child
        document.documentElement.append(line);
      }
      const { rect, axis, position, reversed } = drop;
      const s = line.style;
      if (position === 'inside') {
        s.background = 'rgba(28,126,214,0.12)';
        s.border = '2px solid #1c7ed6';
        s.left = `${rect.left}px`;
        s.top = `${rect.top}px`;
        s.width = `${rect.width}px`;
        s.height = `${rect.height}px`;
        return;
      }
      s.background = '#1c7ed6';
      s.border = '0';
      // The far edge (bottom or right) is where "after" is, unless the layout runs the other way
      const after = (position === 'after') !== reversed;
      if (axis === 'y') {
        s.left = `${rect.left}px`;
        s.width = `${rect.width}px`;
        s.height = '3px';
        s.top = `${(after ? rect.bottom : rect.top) - 1}px`;
      } else {
        s.top = `${rect.top}px`;
        s.height = `${rect.height}px`;
        s.width = '3px';
        s.left = `${(after ? rect.right : rect.left) - 1}px`;
      }
    },
    hide() {
      line?.remove();
      line = undefined;
    },
  };
}

/**
 * Sets up dragging of nodes on a design page. It has to be set up before the editor's own
 * listeners, which stop events on the story itself: the press has to be seen first, and the
 * release that ends a drag has to be stopped before it selects something
 */
export function setupMove(host: Host) {
  const line = createLine();
  let press:
    | {
        x: number;
        y: number;
        id: string;
        element: Element;
        root: Element;
        storyId: string;
        pointer: number;
      }
    | undefined;
  let dragging = false;
  let drop: Drop | undefined;

  const end = () => {
    press = undefined;
    drop = undefined;
    if (dragging) host.setGesture(undefined);
    dragging = false;
    line.hide();
  };

  window.addEventListener(
    'pointerdown',
    (event) => {
      // A press that never saw its release (the pointer left the page) does not block the next one
      if (press) end();
      if (event.button !== 0 || !host.isEditing() || host.busy()) return;
      if (isOwnUi(event.target) || !(event.target instanceof Element)) return;
      const canvas = host.canvas();
      if (!canvas || !isDesignRoot(canvas.root) || !canvas.root.contains(event.target)) return;
      const element = nodeElement(event.target, canvas.root);
      if (!element) return;
      press = {
        x: event.clientX,
        y: event.clientY,
        id: element.getAttribute(NODE_ATTR)!,
        element,
        root: canvas.root,
        storyId: canvas.storyId,
        pointer: event.pointerId,
      };
    },
    true,
  );

  window.addEventListener(
    'pointermove',
    (event) => {
      if (!press || event.pointerId !== press.pointer) return;
      // Edit mode was turned off after the press: nothing of the page's events is ours any more
      if (!host.isEditing()) return end();
      if (!dragging) {
        if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < THRESHOLD) return;
        dragging = true;
        host.setGesture(end);
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      drop = dropAt(event.clientX, event.clientY, press.root, press.element);
      if (drop) line.show(drop);
      else line.hide();
    },
    true,
  );

  window.addEventListener(
    'pointerup',
    (event) => {
      if (!press || event.pointerId !== press.pointer) return;
      if (!host.isEditing()) return end();
      const done = dragging;
      const move = press &&
        drop && { storyId: press.storyId, id: press.id, target: drop.id, position: drop.position };
      end();
      if (!done) return;
      // A drag is not a click: the release must not select what is under it
      event.preventDefault();
      event.stopImmediatePropagation();
      if (move) host.channel.emit(EVENTS.DESIGN_MOVE, move satisfies DesignMove);
    },
    true,
  );

  window.addEventListener('pointercancel', end, true);
  document.documentElement.addEventListener('mouseleave', end);
  return { cancel: end };
}
