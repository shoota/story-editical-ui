// Design pages: the document a story can hold in `parameters.storyEditor.design`, the one check it
// goes through (`sanitizeDesign`, run by the preview before it renders, by the manager when it
// receives one and by the server before it writes one), and the pure operations on it.
//
// Nothing here is evaluated as code. Text is rendered as text, props are plain data, and every
// field that is not listed is refused, so a document cannot carry anything the renderer does not
// know about.

import { isArgName, isArgValue, MAX_ARGS, type Args } from './args.ts';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export const ELEMENT_TAGS = [
  'div',
  'section',
  'article',
  'header',
  'footer',
  'main',
  'nav',
  'aside',
  'ul',
  'ol',
  'li',
  'p',
  'span',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'a',
  'img',
  'hr',
  'br',
  'strong',
  'em',
  'small',
  'figure',
  'figcaption',
  'blockquote',
] as const;
export type ElementTag = (typeof ELEMENT_TAGS)[number];

const TAGS = new Set<string>(ELEMENT_TAGS);
const VOID_TAGS = new Set<string>(['img', 'hr', 'br']);
export const isElementTag = (tag: unknown): tag is ElementTag =>
  typeof tag === 'string' && TAGS.has(tag);
/** Elements that cannot have children */
export const isVoidTag = (tag: string) => VOID_TAGS.has(tag);

export const DESIGN_VERSION = 1;
export const MAX_DESIGN_NODES = 2000;
export const MAX_DESIGN_DEPTH = 40;
export const MAX_NODE_TEXT = 2000;
export const MAX_NODE_NAME = 80;
export const MAX_ATTR_VALUE = 500;
/** The longest custom element name that is taken for one, and the longest slot name */
export const MAX_ELEMENT_NAME = 60;
export const MAX_SLOT_NAME = 40;
export const MAX_PROPS_JSON = 10_000;
/** The whole document, as JSON: 2000 nodes of full props would otherwise be written to a story file */
export const MAX_DESIGN_JSON = 400_000;
const MAX_PROP_DEPTH = 8;

interface NodeBase {
  /** `n` and digits (`n7`). Unique in the document. Visual edits are anchored to it */
  id: string;
  /** The label in the layers list */
  name?: string;
}

export interface ComponentNode extends NodeBase {
  kind: 'component';
  /** The id of a story of the design system. The renderer loads it and renders its `component` */
  story: string;
  /**
   * The story is embedded: the page shows what the story's own `render` makes of its args, not the
   * story's `component`. `props` are then args laid over the story's own, and there are no children
   * (the story decides what it renders). Only `true` is valid (feature `embedStory`)
   */
  embed?: true;
  /**
   * The story's `component` is a custom element (a tag name such as `my-button`, as a design system
   * built on Web Components writes it): the page renders the tag, its props go onto the element and
   * its children are the element's own, so they can fill its slots. Only `true` is valid, and not
   * with `embed` (feature `webComponents`)
   */
  element?: true;
  props?: Record<string, Json>;
  /**
   * Props that follow a story arg: prop name to arg name. The prop's own value stays as the
   * fallback, shown while the arg holds nothing the prop may take (see `propsOf`)
   */
  bind?: Record<string, string>;
  children?: DesignNode[];
}

export interface ElementNode extends NodeBase {
  kind: 'element';
  tag: ElementTag;
  attrs?: Record<string, string>;
  children?: DesignNode[];
}

export interface TextNode extends NodeBase {
  kind: 'text';
  /** The fallback text. With `arg`, the page shows the arg's value instead (see `textOf`) */
  text: string;
  /** The name of the story arg this text follows, so the Controls panel edits it */
  arg?: string;
}

export type DesignNode = ComponentNode | ElementNode | TextNode;

export interface DesignDoc {
  version: typeof DESIGN_VERSION;
  nodes: DesignNode[];
}

export const emptyDesign = (): DesignDoc => ({ version: DESIGN_VERSION, nodes: [] });

// ---- Node identity ----------------------------------------------------------------------------

export const NODE_ATTR = 'data-se-node';
/** Set next to `NODE_ATTR` on an element whose stamp was put there from outside (a component's) */
export const NODE_STAMP_ATTR = 'data-se-stamped';
/** Written by the page on the element of a custom element node, which holds other nodes (a drag may drop inside it) */
export const HOLDS_ATTR = 'data-se-holds';

export const isNodeId = (id: unknown): id is string =>
  typeof id === 'string' && /^n\d{1,6}$/.test(id);

/** The selector of the element that carries a node */
export const nodeSelector = (id: string) => `[${NODE_ATTR}="${id}"]`;

/** The id a selector is anchored to, if it is anchored to a node */
export const selectorNode = (selector: string) =>
  /^\[data-se-node="(n\d{1,6})"\]/.exec(selector)?.[1];

/** The same path, anchored to another node: what an edit becomes when the node is copied */
export const reanchorSelector = (selector: string, id: string) =>
  selectorNode(selector)
    ? nodeSelector(id) + selector.slice(nodeSelector(selectorNode(selector)!).length)
    : selector;

/** The name of a slot of a custom element: what a `slot` attribute may hold (empty is no slot) */
export const isSlotName = (value: unknown): value is string =>
  typeof value === 'string' &&
  new RegExp(`^[A-Za-z][A-Za-z0-9_-]{0,${MAX_SLOT_NAME - 1}}$`).test(value);

const RESERVED_ELEMENT_NAMES = new Set([
  'annotation-xml',
  'color-profile',
  'font-face',
  'font-face-src',
  'font-face-uri',
  'font-face-format',
  'font-face-name',
  'missing-glyph',
]);

/**
 * `value` when it can be the name of a custom element: lowercase ASCII letters, digits, "_" and "-"
 * from a letter, with a hyphen in it, and not one of the eight names the standard keeps for itself.
 * The standard allows more (a ".", and letters outside ASCII); what is left out is what JSX cannot
 * write as a tag, so a name that passes here can also be exported. What a story names as its
 * `component` and is not a function is taken for a tag only through this
 */
export const customElementTag = (value: unknown): string | undefined =>
  typeof value === 'string' &&
  value.length <= MAX_ELEMENT_NAME &&
  /^[a-z][a-z0-9_-]*-[a-z0-9_-]*$/.test(value) &&
  !RESERVED_ELEMENT_NAMES.has(value)
    ? value
    : undefined;

/** The story ids look like `example-button--primary` */
export const isStoryId = (id: unknown): id is string =>
  typeof id === 'string' && id.length <= 200 && /^[a-z0-9][a-z0-9-]*--[a-z0-9][a-z0-9-]*$/.test(id);

// ---- Checks -----------------------------------------------------------------------------------

export type DesignResult = { ok: true; doc: DesignDoc } | { ok: false; error: string };

const fail = (error: string): never => {
  throw new DesignError(error);
};
class DesignError extends Error {}

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

/** Props the component's own props object can never carry (`key` and `ref` are common names in data) */
const FORBIDDEN_PROP = /^(?:ref|key|style)$/i;
/** Key names refused at any depth, because a component may spread any of its props into an element */
const FORBIDDEN_KEY = /^(?:__proto__|constructor|prototype)$/;
const FORBIDDEN_KEY_ANY_CASE = /^(?:dangerouslySetInnerHTML|innerHTML|outerHTML|srcDoc)$/i;
/** The editor's own marks: a prop that forges one would make two elements answer to one node */
const EDITOR_MARK = /^data-se-/i;
/**
 * An event handler under any spelling. A prop named `onClick` can only be a handler. Under any
 * other spelling that starts with "on" (`onclick`, `Onclick`, `ONCLICK`) a text or a list is
 * refused wherever it is: React writes a prop it does not know as an attribute under the name it
 * was given (the text a list makes of its items), a browser lower-cases the name of an attribute
 * it is given, and a list under `Onclick` became `onclick="…"` on a custom element (measured: it
 * ran on a click, and with `Onfocus` and `autofocus` it ran with no click). A switch, a number,
 * `null` or an object makes no code (an object is `[object Object]`), so those are values
 */
const isHandlerName = (key: string, value: unknown) =>
  /^on[A-Z]/.test(key) || (/^on/i.test(key) && (typeof value === 'string' || Array.isArray(value)));

const isForbiddenKey = (key: string, value: unknown) =>
  FORBIDDEN_KEY.test(key) ||
  FORBIDDEN_KEY_ANY_CASE.test(key) ||
  EDITOR_MARK.test(key) ||
  isHandlerName(key, value);

/**
 * A string a browser would take for a URL it can run or that carries a document: refused wherever
 * it is, because a component may put any of its props into a link or an address. Browsers drop tabs
 * and line breaks anywhere in a URL and trim control characters and spaces at its start, so the
 * text is read the way they read it. Prose that happens to start with "Data:" is not a URL
 */
const UNSAFE_URL = /^(?:javascript|vbscript)\s*:|^data:\s*[a-z]+\/[a-z0-9.+-]+/i;
const DATA_IMAGE = /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]*$/i;

const looksLikeUnsafeUrl = (value: string) => {
  const url = value.replace(/[\t\n\r]/g, '').replace(/^[\u0000-\u0020]+/, '');
  return UNSAFE_URL.test(url) && !DATA_IMAGE.test(url);
};

function checkJson(value: unknown, path: string, depth: number): Json {
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) fail(`${path} is not a finite number`);
    return value;
  }
  if (typeof value === 'string') {
    if (looksLikeUnsafeUrl(value)) fail(`${path} is not allowed`);
    return value;
  }
  if (depth >= MAX_PROP_DEPTH) return fail(`${path} is nested too deeply`);
  if (Array.isArray(value)) {
    return value.map((item, index) => checkJson(item, `${path}[${index}]`, depth + 1));
  }
  if (!isPlainObject(value)) return fail(`${path} is not plain data`);
  const result: Record<string, Json> = {};
  for (const [key, item] of Object.entries(value)) {
    if (isForbiddenKey(key, item)) fail(`${path} has a key that is not allowed`);
    result[key] = checkJson(item, `${path}.${key}`, depth + 1);
  }
  return result;
}

function checkProps(value: unknown, where: string): Record<string, Json> {
  if (!isPlainObject(value)) return fail(`${where}: props must be an object`);
  const result: Record<string, Json> = {};
  for (const [key, item] of Object.entries(value)) {
    if (FORBIDDEN_PROP.test(key) || isForbiddenKey(key, item)) {
      fail(`${where}: prop "${key.slice(0, 40)}" is not allowed`);
    }
    result[key] = checkJson(item, `${where}: prop "${key.slice(0, 40)}"`, 1);
  }
  if (JSON.stringify(result).length > MAX_PROPS_JSON) {
    fail(`${where}: props are too large (max ${MAX_PROPS_JSON} characters)`);
  }
  return result;
}

/** The URL forms an attribute may hold: `http(s)://`, `#`, or a path with no scheme */
const SAFE_URL = /^(?:https?:\/\/[^\s\\]+|#[^\s\\]*|(?!\/\/)[^\s:\\]*)$/;
const ATTRS: Record<string, readonly string[] | undefined> = {
  href: ['a'],
  src: ['img'],
  alt: ['img'],
  title: undefined,
  /** Which slot of a custom element the element goes into (see `isSlotName`) */
  slot: undefined,
  role: undefined,
  'aria-label': undefined,
};

function checkAttrs(value: unknown, tag: string, where: string): Record<string, string> {
  if (!isPlainObject(value)) return fail(`${where}: attrs must be an object`);
  const result: Record<string, string> = {};
  for (const [name, raw] of Object.entries(value)) {
    if (!Object.hasOwn(ATTRS, name))
      fail(`${where}: attribute "${name.slice(0, 40)}" is not allowed`);
    const only = ATTRS[name];
    if (only && !only.includes(tag)) fail(`${where}: <${tag}> cannot have "${name}"`);
    if (typeof raw !== 'string' || raw.length > MAX_ATTR_VALUE) {
      fail(
        `${where}: attribute "${name}" must be a string of at most ${MAX_ATTR_VALUE} characters`,
      );
    }
    const text = raw as string;
    if (/[\u0000-\u001f\u007f]/.test(text))
      fail(`${where}: attribute "${name}" has a control character`);
    if (name === 'slot' && !isSlotName(text)) {
      fail(
        `${where}: a slot name is letters, digits, "_" and "-", from a letter, up to ${MAX_SLOT_NAME}`,
      );
    }
    if ((name === 'href' || name === 'src') && !SAFE_URL.test(text)) {
      fail(`${where}: attribute "${name}" must be an http(s) URL, a "#" anchor or a path`);
    }
    result[name] = text;
  }
  return result;
}

const KEYS = {
  component: ['id', 'name', 'kind', 'story', 'embed', 'element', 'props', 'bind', 'children'],
  element: ['id', 'name', 'kind', 'tag', 'attrs', 'children'],
  text: ['id', 'name', 'kind', 'text', 'arg'],
} as const;

export const MAX_BINDINGS = 20;

/**
 * A prop name that props may carry, for the kind of value it is given (`only` and `online` may be
 * switches or numbers, but a text or a list under a name that starts with "on" is refused: see
 * `isHandlerName`)
 */
export const isPropName = (prop: string, value: unknown) =>
  prop.length <= 60 && !FORBIDDEN_PROP.test(prop) && !isForbiddenKey(prop, value);

/** A prop name that props may carry. An arg's value is text, so a name that takes text is checked */
export const isBindableProp = (prop: string) => isPropName(prop, '');

function checkBind(value: unknown, where: string): Record<string, string> {
  if (!isPlainObject(value)) return fail(`${where}: bind must be an object`);
  const entries = Object.entries(value);
  if (entries.length > MAX_BINDINGS) fail(`${where}: too many linked props (max ${MAX_BINDINGS})`);
  const result: Record<string, string> = {};
  for (const [prop, arg] of entries) {
    // The value is text, so a prop that reads as an event handler (`onclick`) is refused
    if (!isBindableProp(prop) || isHandlerName(prop, 'text')) {
      fail(`${where}: prop "${prop.slice(0, 40)}" cannot follow an arg`);
    }
    if (!isArgName(arg)) fail(`${where}: "${prop.slice(0, 40)}" follows an arg with a bad name`);
    result[prop] = arg as string;
  }
  return result;
}

interface Walk {
  seen: Set<string>;
  count: number;
}

function checkNode(raw: unknown, depth: number, walk: Walk): DesignNode {
  if (depth > MAX_DESIGN_DEPTH) fail(`The document is nested too deeply (max ${MAX_DESIGN_DEPTH})`);
  if (!isPlainObject(raw)) return fail('A node must be an object');
  if (++walk.count > MAX_DESIGN_NODES) fail(`Too many nodes (max ${MAX_DESIGN_NODES})`);

  const { id, name, kind } = raw;
  if (!isNodeId(id)) return fail('A node needs an id such as "n7"');
  if (walk.seen.has(id)) fail(`Two nodes have the id ${id}`);
  walk.seen.add(id);
  if (kind !== 'component' && kind !== 'element' && kind !== 'text') {
    return fail(`${id}: unknown kind`);
  }
  for (const key of Object.keys(raw)) {
    if (!(KEYS[kind] as readonly string[]).includes(key)) {
      fail(`${id}: field "${key.slice(0, 40)}" is not allowed`);
    }
  }

  const base: NodeBase = { id };
  if (name !== undefined) {
    if (typeof name !== 'string' || name.length > MAX_NODE_NAME) {
      fail(`${id}: name must be a string of at most ${MAX_NODE_NAME} characters`);
    }
    base.name = (name as string).replace(/\s+/g, ' ').trim();
    if (!base.name) delete base.name;
  }

  if (kind === 'text') {
    const { text } = raw;
    if (typeof text !== 'string' || text.length > MAX_NODE_TEXT) {
      fail(`${id}: text must be a string of at most ${MAX_NODE_TEXT} characters`);
    }
    const node: TextNode = { ...base, kind, text: text as string };
    if (raw.arg !== undefined) {
      if (!isArgName(raw.arg)) fail(`${id}: arg is not a valid arg name`);
      node.arg = raw.arg as string;
    }
    return node;
  }

  const children = (): DesignNode[] | undefined => {
    if (raw.children === undefined) return undefined;
    if (!Array.isArray(raw.children)) return fail(`${id}: children must be a list`);
    const list = raw.children.map((child) => checkNode(child, depth + 1, walk));
    return list.length > 0 ? list : undefined;
  };

  if (kind === 'component') {
    const { story, props } = raw;
    if (!isStoryId(story)) return fail(`${id}: story must be a story id`);
    const node: ComponentNode = { ...base, kind, story };
    if (raw.embed !== undefined) {
      if (raw.embed !== true) fail(`${id}: embed must be true`);
      node.embed = true;
    }
    if (raw.element !== undefined) {
      if (raw.element !== true) fail(`${id}: element must be true`);
      if (node.embed) fail(`${id}: a node is an embedded story or a custom element, not both`);
      node.element = true;
    }
    if (props !== undefined) {
      const checked = checkProps(props, id);
      if (Object.keys(checked).length > 0) node.props = checked;
    }
    if (raw.bind !== undefined) {
      const checked = checkBind(raw.bind, id);
      if (Object.keys(checked).length > 0) node.bind = checked;
    }
    const list = children();
    if (list) {
      if (node.embed) fail(`${id}: an embedded story cannot have children`);
      node.children = list;
    }
    return node;
  }

  const { tag, attrs } = raw;
  if (!isElementTag(tag)) return fail(`${id}: <${String(tag).slice(0, 20)}> is not an allowed tag`);
  const node: ElementNode = { ...base, kind, tag };
  if (attrs !== undefined) {
    const checked = checkAttrs(attrs, tag, id);
    if (Object.keys(checked).length > 0) node.attrs = checked;
  }
  const list = children();
  if (list) {
    if (isVoidTag(tag)) fail(`${id}: <${tag}> cannot have children`);
    node.children = list;
  }
  return node;
}

/**
 * Checks a document that came from anywhere (a story file, sessionStorage, a channel event, a
 * request) and returns a clean copy, or why it was refused. The copy shares nothing with the input.
 */
export function sanitizeDesign(input: unknown): DesignResult {
  try {
    if (!isPlainObject(input)) return fail('The design must be an object');
    for (const key of Object.keys(input)) {
      if (key !== 'version' && key !== 'nodes') fail(`Field "${key.slice(0, 40)}" is not allowed`);
    }
    if (input.version !== DESIGN_VERSION)
      fail(`Unsupported design version (expected ${DESIGN_VERSION})`);
    if (!Array.isArray(input.nodes)) return fail('nodes must be a list');
    const walk: Walk = { seen: new Set(), count: 0 };
    const nodes = input.nodes.map((node) => checkNode(node, 1, walk));
    if (JSON.stringify(nodes).length > MAX_DESIGN_JSON) {
      fail(`The document is too large (max ${MAX_DESIGN_JSON} characters as JSON)`);
    }
    const doc: DesignDoc = { version: DESIGN_VERSION, nodes };
    if (boundArgs(doc).length > MAX_ARGS) {
      fail(`A page can follow at most ${MAX_ARGS} different args`);
    }
    return { ok: true, doc };
  } catch (error) {
    if (error instanceof DesignError) return { ok: false, error: error.message };
    throw error;
  }
}

/** The document, or undefined when it is not valid */
export const parseDesign = (input: unknown) => {
  const result = sanitizeDesign(input);
  return result.ok ? result.doc : undefined;
};

/**
 * Keeps the props of a story's args that can go into a document: plain data under a name that is
 * allowed. What cannot (functions, elements, class instances) is left out and named in `dropped`.
 */
export function plainProps(args: unknown): { props: Record<string, Json>; dropped: string[] } {
  const props: Record<string, Json> = {};
  const dropped: string[] = [];
  if (!args || typeof args !== 'object') return { props, dropped };
  let total = 2;
  for (const [key, value] of Object.entries(args)) {
    try {
      const checked = checkProps({ [key]: value }, 'args');
      total += JSON.stringify(checked).length;
      if (total > MAX_PROPS_JSON) throw new DesignError('too large');
      Object.assign(props, checked);
    } catch (error) {
      if (!(error instanceof DesignError)) throw error;
      dropped.push(key);
    }
  }
  return { props, dropped };
}

// ---- Operations -------------------------------------------------------------------------------

export function walkNodes(
  nodes: DesignNode[],
  visit: (node: DesignNode, depth: number) => void,
  depth = 1,
) {
  for (const node of nodes) {
    visit(node, depth);
    if (node.kind !== 'text' && node.children) walkNodes(node.children, visit, depth + 1);
  }
}

export const countNodes = (doc: DesignDoc) => {
  let count = 0;
  walkNodes(doc.nodes, () => count++);
  return count;
};

export function findNode(doc: DesignDoc, id: string): DesignNode | undefined {
  let found: DesignNode | undefined;
  walkNodes(doc.nodes, (node) => {
    if (node.id === id) found = node;
  });
  return found;
}

export const canHaveChildren = (node: DesignNode) =>
  (node.kind === 'component' && !node.embed) || (node.kind === 'element' && !isVoidTag(node.tag));

/**
 * What a component node can be marked as, each by an optional feature: an embedded story
 * (`embedStory`) or a custom element (`webComponents`). A page keeps the marked nodes it has when
 * the feature is off, and cannot be given new or changed ones
 */
export type Mark = 'embed' | 'element';

/**
 * What identifies a marked node on a page, for the rule that a page keeps the ones it had when
 * the feature is off: the node's own fields except its name (a rename changes nothing the page
 * shows). Canonical: the document has been through `sanitizeDesign`
 */
export const embedSignature = (node: ComponentNode) =>
  JSON.stringify([
    node.id,
    node.story,
    sortedKeys(node.props ?? null),
    sortedKeys(node.bind ?? null),
  ]);

/** The value with the keys of every object in order, so two orders of the same props are one */
function sortedKeys(value: Json | Record<string, string>): unknown {
  if (Array.isArray(value)) return value.map(sortedKeys);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, sortedKeys((value as Record<string, Json>)[key]!)]),
    );
  }
  return value;
}

/** The nodes of a document that carry `mark`: signature to node id */
export function embedsOf(doc: DesignDoc | undefined, mark: Mark = 'embed'): Map<string, string> {
  const found = new Map<string, string>();
  if (doc) {
    walkNodes(doc.nodes, (node) => {
      if (node.kind === 'component' && node[mark]) found.set(embedSignature(node), node.id);
    });
  }
  return found;
}

/**
 * The ids of the nodes with `mark` that `next` has and `previous` did not (by `embedSignature`):
 * what a page whose feature is off cannot be given
 */
export function addedEmbeds(
  previous: DesignDoc | undefined,
  next: DesignDoc,
  mark: Mark = 'embed',
): string[] {
  const had = embedsOf(previous, mark);
  return [...embedsOf(next, mark)].filter(([signature]) => !had.has(signature)).map(([, id]) => id);
}

/** What is said when a page whose feature is off is given a marked node: it names the nodes */
export const embedRefusal = (ids: string[], mark: Mark = 'embed') =>
  `${mark === 'embed' ? 'Embedding stories' : 'Using custom elements'} is turned off (addon option "features"): ${ids.slice(0, 5).join(', ')}${ids.length > 5 ? ' and more' : ''} ${ids.length === 1 ? 'is' : 'are'} new or changed`;

const maxId = (doc: DesignDoc) => {
  let max = 0;
  walkNodes(doc.nodes, (node) => {
    max = Math.max(max, Number(node.id.slice(1)));
  });
  return max;
};

/** `candidate` and everything under it get fresh ids, so the ids it came with never matter */
function withFreshIds(candidate: DesignNode, next: { value: number }): DesignNode {
  const id = `n${next.value++}`;
  if (candidate.kind === 'text') return { ...candidate, id };
  const children = candidate.children?.map((child) => withFreshIds(child, next));
  return { ...candidate, id, ...(children ? { children } : {}) } as DesignNode;
}

/**
 * Adds `candidate` as the last child of `parentId`, or at the end of the page when there is no
 * parent. Returns the new document (and the id the node got), or why it cannot be done. The result
 * is checked as a whole, so the limits hold.
 */
export function appendNode(
  doc: DesignDoc,
  parentId: string | undefined,
  candidate: DesignNode,
): { doc: DesignDoc; id: string } | { error: string } {
  const next = { value: maxId(doc) + 1 };
  const node = withFreshIds(candidate, next);
  const append = (list: DesignNode[]): DesignNode[] => [...list, node];
  let nodes: DesignNode[];
  if (parentId === undefined) {
    nodes = append(doc.nodes);
  } else {
    const parent = findNode(doc, parentId);
    if (!parent) return { error: 'The target no longer exists' };
    if (!canHaveChildren(parent))
      return { error: 'The selected element cannot hold other elements' };
    const rebuild = (list: DesignNode[]): DesignNode[] =>
      list.map((item) => {
        if (item.id === parentId && item.kind !== 'text') {
          return { ...item, children: append(item.children ?? []) } as DesignNode;
        }
        if (item.kind !== 'text' && item.children) {
          return { ...item, children: rebuild(item.children) } as DesignNode;
        }
        return item;
      });
    nodes = rebuild(doc.nodes);
  }
  const checked = sanitizeDesign({ version: DESIGN_VERSION, nodes });
  return checked.ok ? { doc: checked.doc, id: node.id } : { error: checked.error };
}

/** Takes a node out, with everything under it. `removed` lists every id that went */
export function removeNode(doc: DesignDoc, id: string): { doc: DesignDoc; removed: string[] } {
  const removed: string[] = [];
  const drop = (list: DesignNode[]): DesignNode[] =>
    list.flatMap((node) => {
      if (node.id === id) {
        walkNodes([node], (gone) => removed.push(gone.id));
        return [];
      }
      if (node.kind !== 'text' && node.children) {
        const children = drop(node.children);
        const { children: _, ...rest } = node;
        return [(children.length > 0 ? { ...rest, children } : rest) as DesignNode];
      }
      return [node];
    });
  const nodes = drop(doc.nodes);
  return { doc: removed.length > 0 ? { version: DESIGN_VERSION, nodes } : doc, removed };
}

/** The name a node is listed under */
export function nodeLabel(node: DesignNode) {
  if (node.name) return node.name;
  if (node.kind === 'element') return node.tag;
  if (node.kind === 'text') {
    const text = node.text.replace(/\s+/g, ' ').trim();
    return `"${text.length > 24 ? `${text.slice(0, 24)}…` : text}"`;
  }
  return node.story.split('--').join(' / ');
}

export const sameDesign = (a: DesignDoc | undefined, b: DesignDoc | undefined) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// ---- Following args ---------------------------------------------------------------------------
// A text or a prop may follow a story arg, so the Controls panel edits it. The values come from
// the preview's args, which anything running there can set, so what is used is checked here the way
// a document's own text and props are: text may be any string; a prop takes a string, a number or
// a boolean, and a string is refused when a browser would take it for a URL it can run.

/** Whether an arg's value may be the value of the prop `prop` */
export const isBoundValue = (prop: string, value: unknown) =>
  isArgValue(value) &&
  isBindableProp(prop) &&
  (typeof value !== 'string' || !looksLikeUnsafeUrl(value));

const own = (args: Args | undefined, name: string) =>
  args && Object.hasOwn(args, name) ? args[name] : undefined;

/** The text a text node shows: its arg's value when that is a string, its own text otherwise */
export function textOf(node: TextNode, args?: Args): string {
  const value = node.arg ? own(args, node.arg) : undefined;
  return typeof value === 'string' && value.length <= MAX_NODE_TEXT ? value : node.text;
}

/** The props a component node renders with: its own, over which the args it follows are laid */
export function propsOf(node: ComponentNode, args?: Args): Record<string, Json> {
  const props: Record<string, Json> = { ...node.props };
  for (const [prop, name] of Object.entries(node.bind ?? {})) {
    const value = own(args, name);
    if (value !== undefined && isBoundValue(prop, value)) props[prop] = value;
  }
  return props;
}

/** The names of the args a document follows */
export function boundArgs(doc: DesignDoc): string[] {
  const names = new Set<string>();
  walkNodes(doc.nodes, (node) => {
    if (node.kind === 'text' && node.arg) names.add(node.arg);
    if (node.kind === 'component')
      for (const name of Object.values(node.bind ?? {})) names.add(name);
  });
  return [...names];
}
