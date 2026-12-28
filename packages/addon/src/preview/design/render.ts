import {
  Component,
  createElement,
  type ErrorInfo,
  Fragment,
  type ReactNode,
  useLayoutEffect,
  useMemo,
  useSyncExternalStore,
  version as reactVersion,
} from 'react';
import {
  type ComponentNode,
  type DesignDoc,
  type DesignNode,
  type ElementNode,
  HOLDS_ATTR,
  isVoidTag,
  NODE_ATTR,
  propsOf,
  sanitizeDesign,
  textOf,
} from '../../shared/design.ts';
import { type Args, MAX_READ_ARGS, sanitizeArgs } from '../../shared/args.ts';
import { DRAFT_KEY, parseDrafts } from '../../shared/overrides.ts';
import { refusedHostProp, reactWritesProperties } from './host-props.ts';
import { SeNode, stampNodes } from './stamp.ts';
import {
  loadStoryEntry,
  IS_ELEMENT,
  NO_COMPONENT,
  NOT_ELEMENT,
  storiesVersion,
  storyEntry,
  subscribeStories,
} from './stories.ts';

// Renders a design document. The result has no wrapper elements: an `element` node is the element
// it names, and a `component` node is the output of the component and nothing around it.

const PLACEHOLDER_STYLE = {
  outline: '1px dashed #c0392b',
  outlineOffset: -1,
  padding: 8,
  font: '12px/1.4 ui-monospace, monospace',
  color: '#c0392b',
  background: 'rgba(192, 57, 43, 0.06)',
} as const;

interface BoundaryProps {
  id: string;
  /** Why there is no component to show (not loaded yet, could not be loaded) */
  reason?: string;
  /** What the node's children render to: shown in the placeholder so they stay selectable */
  kids: ReactNode[];
  /** Said after the message of a component that threw, to say what the page does not do for it */
  hint?: string;
  /** Changes when the node does, so a failure is tried again after an edit */
  resetKey: string;
  children?: ReactNode;
}

/** Keeps one component that throws from taking the whole page down */
class Boundary extends Component<BoundaryProps, { error?: string; key?: string }> {
  state: { error?: string; key?: string } = {};

  static getDerivedStateFromError(error: unknown) {
    const text = (error instanceof Error ? error.message : String(error)).replace(/\s+/g, ' ');
    return { error: text.length > 200 ? `${text.slice(0, 199)}…` : text };
  }

  static getDerivedStateFromProps(props: BoundaryProps, state: { error?: string; key?: string }) {
    return state.key === props.resetKey ? null : { error: undefined, key: props.resetKey };
  }

  componentDidCatch(_error: unknown, _info: ErrorInfo) {}

  render() {
    const { id, reason, kids, hint, children } = this.props;
    const problem = this.state.error ? `${this.state.error}${hint ? ` (${hint})` : ''}` : reason;
    if (!problem && children) return children;
    return createElement(
      'div',
      // `data-se-placeholder`: this is not the page, so "Copy as HTML" does not copy it
      {
        [NODE_ATTR]: id,
        role: 'alert',
        style: PLACEHOLDER_STYLE,
        'data-se-placeholder': '',
      },
      problem ?? 'Empty',
      ...kids,
    );
  }
}

function renderNodes(nodes: DesignNode[] | undefined, args: Args): ReactNode[] {
  return (nodes ?? []).map((node) => renderNode(node, args));
}

/**
 * The story's own render, called while this component renders so that it may use hooks. It is
 * keyed by the story (a node that now names another story starts again, not with the hooks of
 * the one before), and the args object only changes when the props do: a render that lists
 * `args` as a dependency of an effect would otherwise run it on every render
 */
function EmbeddedStory(props: {
  render: (args: Record<string, unknown>) => ReactNode;
  args: Record<string, unknown>;
}): ReactNode {
  const json = JSON.stringify(props.args);
  const stable = useMemo(() => props.args, [json]);
  return props.render(stable);
}

/** Why a custom element cannot be made with these props, if it cannot */
function elementReason(story: string, props: Record<string, unknown>): string | undefined {
  if (!reactWritesProperties(reactVersion)) {
    return `${story}: Custom elements need React 19 (this page has React ${reactVersion}, which writes every prop as a text attribute)`;
  }
  const name = refusedHostProp(Object.keys(props));
  return name === undefined
    ? undefined
    : `${story}: The prop "${name.slice(0, 40)}" is a name that every element uses itself (a method, an event handler, or a property that is not for setting): give it another name`;
}

function renderComponent(node: ComponentNode, args: Args): ReactNode {
  const entry = storyEntry(node.story);
  // Not loaded yet: ask. The page renders again when it arrives
  if (!entry || entry.status === 'loading') void loadStoryEntry(node.story);
  const kids = renderNodes(node.children, args);
  // What the props follow is checked again here, whatever set the arg (see `propsOf`)
  const props = propsOf(node, args);
  const reason =
    !entry || entry.status === 'loading'
      ? `Loading ${node.story}…`
      : entry.status === 'error'
        ? `${node.story}: ${entry.message}`
        : node.embed && !entry.renderStory
          ? `${node.story}: ${entry.embedError ?? 'This story cannot be embedded'}`
          : !node.embed && entry.component === undefined
            ? `${node.story}: ${NO_COMPONENT}`
            : !node.embed && node.element && typeof entry.component !== 'string'
              ? `${node.story}: ${NOT_ELEMENT}`
              : !node.embed && !node.element && typeof entry.component === 'string'
                ? `${node.story}: ${IS_ELEMENT}`
                : !node.embed && node.element
                  ? elementReason(node.story, props)
                  : undefined;
  // The story's own render when the node embeds the story, its component otherwise
  const shown =
    entry?.status === 'ready' && !reason
      ? node.embed
        ? createElement(EmbeddedStory, {
            key: node.story,
            render: entry.renderStory!,
            args: { ...props },
          })
        : createElement(
            entry.component as never,
            // The key changes when an element is defined after the page stopped waiting for it, so
            // that it is made again with its class (a property is only set on an element that has
            // one). The mark says that a drag on the canvas may drop inside it
            typeof entry.component === 'string'
              ? { ...props, key: `g${entry.generation ?? 0}`, [HOLDS_ATTR]: '' }
              : { ...props },
            ...kids,
          )
      : undefined;
  return createElement(
    Boundary,
    {
      key: node.id,
      id: node.id,
      reason,
      kids,
      hint: node.embed ? 'decorators set on the story or its meta are not applied here' : undefined,
      // A failure is tried again after an edit: of the props, of the story or of the way it is used
      resetKey: `${node.embed ? 'embed' : node.element ? 'element' : 'component'} ${node.story} ${JSON.stringify(props)}`,
    },
    shown && createElement(SeNode, { id: node.id }, shown),
  );
}

function renderElement(node: ElementNode, args: Args): ReactNode {
  const props: Record<string, unknown> = { key: node.id, [NODE_ATTR]: node.id, ...node.attrs };
  return isVoidTag(node.tag)
    ? createElement(node.tag, props)
    : createElement(node.tag, props, ...renderNodes(node.children, args));
}

function renderNode(node: DesignNode, args: Args): ReactNode {
  if (node.kind === 'text') return textOf(node, args);
  return node.kind === 'component' ? renderComponent(node, args) : renderElement(node, args);
}

// ---- The document a page shows ----------------------------------------------------------------

const readDrafts = () => {
  try {
    return sessionStorage.getItem(DRAFT_KEY);
  } catch {
    return null;
  }
};

const subscribeDrafts = (listener: () => void) => {
  const onStorage = (event: StorageEvent) => {
    if (event.key === DRAFT_KEY) listener();
  };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
};

/** The document the page should show: the draft's if there is one, otherwise the saved one */
export function currentDesign(storyId: string, saved: unknown, rawDrafts = readDrafts()) {
  const draft = parseDrafts(rawDrafts)[storyId]?.design;
  return draft ? ({ ok: true, doc: draft } as const) : sanitizeDesign(saved);
}

/** The ids of the stories a document uses, so they can be loaded before the first render */
export function storiesOf(doc: DesignDoc) {
  const ids = new Set<string>();
  const visit = (nodes: DesignNode[]) => {
    for (const node of nodes) {
      if (node.kind === 'component') ids.add(node.story);
      if (node.kind !== 'text' && node.children) visit(node.children);
    }
  };
  visit(doc.nodes);
  return [...ids];
}

/** Roots that hold a design page, so the editor knows whose elements carry component stamps */
const designRoots = new WeakSet<Element>();
export const isDesignRoot = (root: Element) => designRoots.has(root);
export const stampDesign = (root: HTMLElement) => {
  if (designRoots.has(root)) stampNodes(root);
};

export function DesignRoot(props: {
  storyId: string;
  saved: unknown;
  canvas?: Element;
  /** The story's args as Storybook holds them: what the nodes that follow an arg show */
  values?: unknown;
}) {
  const { storyId, saved, canvas, values } = props;
  // Anything in the preview can set an arg, so only plain values are let through
  const args = useMemo(() => sanitizeArgs(values, MAX_READ_ARGS), [values]);
  const drafts = useSyncExternalStore(subscribeDrafts, readDrafts);
  // Re-render when a story finishes loading
  useSyncExternalStore(subscribeStories, storiesVersion);
  const result = useMemo(() => currentDesign(storyId, saved, drafts), [storyId, saved, drafts]);

  useLayoutEffect(() => {
    if (!canvas) return;
    designRoots.add(canvas);
    stampNodes(canvas);
    return () => {
      designRoots.delete(canvas);
    };
  });

  if (!result.ok) {
    return createElement(
      'div',
      { role: 'alert', style: PLACEHOLDER_STYLE, 'data-se-ui': '' },
      `The design of this story is not valid: ${result.error}`,
    );
  }
  return createElement(Fragment, null, ...renderNodes(result.doc.nodes, args));
}
