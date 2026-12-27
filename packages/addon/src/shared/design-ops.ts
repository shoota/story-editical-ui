import {
  type DesignDoc,
  type DesignNode,
  DESIGN_VERSION,
  ELEMENT_TAGS,
  findNode,
  isSlotName,
  isVoidTag,
  type Json,
  MAX_NODE_NAME,
  sanitizeDesign,
  walkNodes,
} from './design.ts';

// Structure operations on a document (roadmap M4). Every one is pure: it takes a document and
// ids and returns the new document or why it cannot be done. Ids come from the panel and, for a
// drag on the canvas, from the preview, so nothing here trusts them: an id that is not in the
// document, a parent that cannot hold children or that is inside the node being moved, and a
// result over a limit are all refused, and the result is checked as a whole before it is returned.

/** Where a node goes: inside `parent` (the page itself when there is none), before the sibling `before` (last when there is none) */
export interface Place {
  parent?: string;
  before?: string;
}

export type Done<T = unknown> = ({ doc: DesignDoc } & T) | { error: string };

type Container = DesignNode & { kind: 'element' | 'component' };

const hasChildren = (node: DesignNode): node is Container => node.kind !== 'text';

/**
 * An element that is not void is a place to put things, and so is a custom element (what is put
 * into it is its own content). A component that is not one may not render what it is given
 */
export const isContainer = (node: DesignNode | undefined) =>
  (node?.kind === 'element' && !isVoidTag(node.tag)) ||
  (node?.kind === 'component' && node.element === true);

const childrenOf = (doc: DesignDoc, parent: string | undefined): DesignNode[] | undefined => {
  if (parent === undefined) return doc.nodes;
  const node = findNode(doc, parent);
  return node && hasChildren(node) ? (node.children ?? []) : undefined;
};

/** The node's parent id (undefined at page level) and its position among its siblings */
export function where(doc: DesignDoc, id: string) {
  let found: { parent: string | undefined; index: number; count: number } | undefined;
  const look = (list: DesignNode[], parent: string | undefined) => {
    list.forEach((node, index) => {
      if (node.id === id) found = { parent, index, count: list.length };
      if (hasChildren(node) && node.children) look(node.children, node.id);
    });
  };
  look(doc.nodes, undefined);
  return found;
}

/** Applies `change` to the list of children of `parent` (the page level when there is none) */
function editList(
  doc: DesignDoc,
  parent: string | undefined,
  change: (list: DesignNode[]) => DesignNode[],
): DesignNode[] {
  if (parent === undefined) return change(doc.nodes);
  const rebuild = (list: DesignNode[]): DesignNode[] =>
    list.map((node) => {
      if (!hasChildren(node)) return node;
      if (node.id === parent)
        return { ...node, children: change(node.children ?? []) } as DesignNode;
      return node.children ? ({ ...node, children: rebuild(node.children) } as DesignNode) : node;
    });
  return rebuild(doc.nodes);
}

/** The result as a whole goes through the one check, so the limits hold and the key order is canonical */
function finish(nodes: DesignNode[]): { doc: DesignDoc } | { error: string } {
  const checked = sanitizeDesign({ version: DESIGN_VERSION, nodes });
  return checked.ok ? { doc: checked.doc } : { error: checked.error };
}

const without = (list: DesignNode[], id: string) => list.filter((node) => node.id !== id);

/** Takes `id` out of the document and puts it at `place` */
export function moveNode(doc: DesignDoc, id: string, place: Place): Done {
  const node = findNode(doc, id);
  if (!node) return { error: 'The element no longer exists' };
  const { parent, before } = place;
  if (before === id) return { doc };
  if (parent !== undefined) {
    const target = findNode(doc, parent);
    if (!target) return { error: 'The target no longer exists' };
    // Only a container takes a node from elsewhere. What a component was given as children can be
    // put in another order, but nothing moves into or out of them from outside
    if (!isContainer(target) && parent !== where(doc, id)!.parent) {
      return { error: 'That element cannot hold other elements' };
    }
    // A node cannot go into itself or into what is under it
    if (parent === id || findNode({ version: DESIGN_VERSION, nodes: [node] }, parent)) {
      return { error: 'An element cannot be moved into itself' };
    }
  }
  const siblings = childrenOf(doc, parent);
  if (!siblings) return { error: 'The target no longer exists' };
  if (before !== undefined && !siblings.some((sibling) => sibling.id === before)) {
    return { error: 'The sibling to go before is not in that container' };
  }
  const taken = editList(doc, where(doc, id)!.parent, (list) => without(list, id));
  const placed = editList({ version: DESIGN_VERSION, nodes: taken }, parent, (list) => {
    const index = before === undefined ? list.length : list.findIndex((item) => item.id === before);
    return [...list.slice(0, index), node, ...list.slice(index)];
  });
  return finish(placed);
}

/** One step among the siblings: -1 is up (earlier), 1 is down (later) */
export function moveBy(doc: DesignDoc, id: string, delta: -1 | 1): Done {
  const spot = where(doc, id);
  if (!spot) return { error: 'The element no longer exists' };
  const list = childrenOf(doc, spot.parent)!;
  const target = spot.index + delta;
  if (target < 0 || target >= list.length) return { error: 'It is at the end already' };
  // Going down is going before the sibling after the next one (or last)
  const before = delta === -1 ? list[target]!.id : list[target + 1]?.id;
  return moveNode(doc, id, { parent: spot.parent, before });
}

export type Position = 'before' | 'after' | 'inside';

/** Moves `id` next to or into `target`, which is what a drop on the canvas or on a layer says */
export function moveRelative(doc: DesignDoc, id: string, target: string, position: Position): Done {
  if (target === id) return { doc };
  if (position === 'inside') return moveNode(doc, id, { parent: target });
  const spot = where(doc, target);
  if (!spot) return { error: 'The target no longer exists' };
  if (position === 'before') return moveNode(doc, id, { parent: spot.parent, before: target });
  const list = childrenOf(doc, spot.parent)!;
  return moveNode(doc, id, { parent: spot.parent, before: list[spot.index + 1]?.id });
}

const maxId = (doc: DesignDoc) => {
  let max = 0;
  walkNodes(doc.nodes, (node) => {
    max = Math.max(max, Number(node.id.slice(1)));
  });
  return max;
};

/** A copy of `node` and everything under it with fresh ids; `ids` maps each old id to its new one */
function copyWithIds(
  node: DesignNode,
  next: { value: number },
  ids: Map<string, string>,
): DesignNode {
  const id = `n${next.value++}`;
  ids.set(node.id, id);
  if (node.kind === 'text') return { ...node, id };
  const children = node.children?.map((child) => copyWithIds(child, next, ids));
  return { ...node, id, ...(children ? { children } : {}) } as DesignNode;
}

/** A copy of a node and what is under it, right after the original. `ids` maps old ids to new ones, so the edits made to the original can follow */
export function duplicateNode(
  doc: DesignDoc,
  id: string,
): Done<{ id: string; ids: Map<string, string> }> {
  const node = findNode(doc, id);
  const spot = where(doc, id);
  if (!node || !spot) return { error: 'The element no longer exists' };
  const ids = new Map<string, string>();
  const copy = copyWithIds(node, { value: maxId(doc) + 1 }, ids);
  const placed = editList(doc, spot.parent, (list) => {
    const index = list.findIndex((item) => item.id === id);
    return [...list.slice(0, index + 1), copy, ...list.slice(index + 1)];
  });
  const result = finish(placed);
  return 'error' in result ? result : { ...result, id: copy.id, ids };
}

/** Puts a new container around a node. The node keeps its id and its place among the others */
export function wrapNode(doc: DesignDoc, id: string, tag = 'div'): Done<{ id: string }> {
  const node = findNode(doc, id);
  const spot = where(doc, id);
  if (!node || !spot) return { error: 'The element no longer exists' };
  if (!(ELEMENT_TAGS as readonly string[]).includes(tag) || isVoidTag(tag)) {
    return { error: 'That tag cannot be a container' };
  }
  const wrapperId = `n${maxId(doc) + 1}`;
  const wrapper = {
    id: wrapperId,
    kind: 'element',
    tag,
    children: [node],
  } as DesignNode;
  const placed = editList(doc, spot.parent, (list) =>
    list.map((item) => (item.id === id ? wrapper : item)),
  );
  const result = finish(placed);
  return 'error' in result ? result : { ...result, id: wrapperId };
}

/** Takes the container away and leaves what was in it where it was: the inverse of `wrapNode` */
export function unwrapNode(doc: DesignDoc, id: string): Done {
  const node = findNode(doc, id);
  const spot = where(doc, id);
  if (!node || !spot) return { error: 'The element no longer exists' };
  if (node.kind !== 'element') return { error: 'Only a container element can be unwrapped' };
  if (!node.children?.length) return { error: 'There is nothing in it to keep. Delete it instead' };
  const kids = node.children;
  const placed = editList(doc, spot.parent, (list) =>
    list.flatMap((item) => (item.id === id ? kids : [item])),
  );
  return finish(placed);
}

/** The name the layers list shows. An empty name goes back to the default one */
export function renameNode(doc: DesignDoc, id: string, name: string): Done {
  const node = findNode(doc, id);
  const spot = where(doc, id);
  if (!node || !spot) return { error: 'The element no longer exists' };
  const clean = name.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  if (clean.length > MAX_NODE_NAME) return { error: `The name is too long (max ${MAX_NODE_NAME})` };
  const placed = editList(doc, spot.parent, (list) =>
    list.map((item) => {
      if (item.id !== id) return item;
      const { name: _, ...rest } = item;
      return (clean ? { ...rest, name: clean } : rest) as DesignNode;
    }),
  );
  return finish(placed);
}

// ---- Text, props and the args they follow ------------------------------------------------------

/** Replaces one node. `change` returns the new node or why it cannot be done */
function changeNode(
  doc: DesignDoc,
  id: string,
  change: (node: DesignNode) => DesignNode | string,
): Done {
  const node = findNode(doc, id);
  const spot = where(doc, id);
  if (!node || !spot) return { error: 'The element no longer exists' };
  const next = change(node);
  if (typeof next === 'string') return { error: next };
  return finish(
    editList(doc, spot.parent, (list) => list.map((item) => (item.id === id ? next : item))),
  );
}

/** The text of a text node (the fallback, when the node follows an arg) */
export function setText(doc: DesignDoc, id: string, text: string): Done {
  return changeNode(doc, id, (node) =>
    node.kind === 'text' ? { ...node, text } : 'That is not a text',
  );
}

/** One prop of a component node. `undefined` takes the prop off */
export function setProp(doc: DesignDoc, id: string, prop: string, value: Json | undefined): Done {
  return changeNode(doc, id, (node) => {
    if (node.kind !== 'component') return 'That is not a component';
    const props = { ...node.props };
    if (value === undefined) delete props[prop];
    else props[prop] = value;
    const { props: _, ...rest } = node;
    return (Object.keys(props).length > 0 ? { ...rest, props } : rest) as DesignNode;
  });
}

/**
 * The slot of a custom element that the node goes into (`slot="icon"`), or none with an empty name.
 * An element carries it as an attribute and a component as its `slot` prop. A text has no
 * attributes: it is wrapped in an element to be given a slot
 */
export function setSlot(doc: DesignDoc, id: string, slot: string): Done {
  const name = slot.trim();
  if (name !== '' && !isSlotName(name))
    return { error: 'A slot name is letters, digits, "_" and "-"' };
  return changeNode(doc, id, (node) => {
    if (node.kind === 'text') return 'A text has no slot: wrap it in an element first';
    if (node.kind === 'element') {
      const attrs = { ...node.attrs };
      if (name === '') delete attrs.slot;
      else attrs.slot = name;
      const { attrs: _, ...rest } = node;
      return (Object.keys(attrs).length > 0 ? { ...rest, attrs } : rest) as DesignNode;
    }
    const props = { ...node.props };
    if (name === '') delete props.slot;
    else props.slot = name;
    const { props: _, ...rest } = node;
    return (Object.keys(props).length > 0 ? { ...rest, props } : rest) as DesignNode;
  });
}

/** Makes a text node follow the arg `arg`, or stop following one (`null`) */
export function linkText(doc: DesignDoc, id: string, arg: string | null): Done {
  return changeNode(doc, id, (node) => {
    if (node.kind !== 'text') return 'That is not a text';
    const { arg: _, ...rest } = node;
    return arg === null ? rest : { ...rest, arg };
  });
}

/** Makes a prop of a component node follow the arg `arg`, or stop following one (`null`) */
export function linkProp(doc: DesignDoc, id: string, prop: string, arg: string | null): Done {
  return changeNode(doc, id, (node) => {
    if (node.kind !== 'component') return 'That is not a component';
    const bind = { ...node.bind };
    if (arg === null) delete bind[prop];
    else bind[prop] = arg;
    const { bind: _, ...rest } = node;
    return (Object.keys(bind).length > 0 ? { ...rest, bind } : rest) as DesignNode;
  });
}
