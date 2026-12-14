import { DRAFT_KEY, parseDrafts, toCssRule } from '../shared/overrides.ts';
import { type ElementOverride, ROOT_ATTR, SOURCE_ATTR } from '../shared/protocol.ts';

/** One Text node whose text was overridden. Remembers the original string so it can be restored on undo */
interface TextState {
  original: string;
  applied: string;
}

export interface Mount {
  storyId: string;
  root: HTMLElement;
  saved: ElementOverride[];
  style: HTMLStyleElement;
  /**
   * Temporary style that shows the not-yet-committed look, for example while dragging. It does not
   * touch element attributes or inline styles.
   * It is removed once the committed edit arrives as a draft (the `storage` event)
   */
  live: HTMLStyleElement;
  /** While an action such as a drag is in progress, live is not removed */
  gesture: boolean;
  liveTimer?: ReturnType<typeof setTimeout>;
  texts: Map<Text, TextState>;
  /** Text nodes of the elements whose text is overridden. Other text updates do not trigger a re-apply */
  watched: Set<Node>;
  status?: string;
  dispose: () => void;
}

export interface AppliedStatus {
  unmatched: string[];
  staleText: string[];
}

export const mounts = new Map<HTMLElement, Mount>();

type Listener = (mount: Mount, status: AppliedStatus | undefined) => void;
let listener: Listener = () => {};
export const onApplied = (next: Listener) => {
  listener = next;
};

let mountedListener: (mount: Mount) => void = () => {};
export const onMounted = (next: (mount: Mount) => void) => {
  mountedListener = next;
};

/** Shows the not-yet-committed look. Pass an empty string to remove it */
export function setLive(mount: Mount, css: string) {
  clearTimeout(mount.liveTimer);
  if (mount.live.textContent !== css) mount.live.textContent = css;
}

/** After an action ends, keeps live until the committed edit arrives as a draft. A deadline covers the case where it never arrives */
export function releaseLive(mount: Mount, afterMs = 1500) {
  mount.gesture = false;
  clearTimeout(mount.liveTimer);
  mount.liveTimer = setTimeout(() => setLive(mount, ''), afterMs);
}

export function findElement(root: HTMLElement, selector: string): Element | null {
  try {
    return selector.startsWith('body')
      ? document.querySelector(selector)
      : root.querySelector(`:scope ${selector}`);
  } catch {
    return null;
  }
}

const sourceFile = (source: string) => source.replace(/:\d+:\d+$/, '');

/** Does not apply an override that now points to a different element because the structure changed */
function matches(element: Element, override: ElementOverride) {
  if (element.localName !== override.tag) return false;
  const actual = element.getAttribute(SOURCE_ATTR);
  if (!actual || !override.source) return true;
  return sourceFile(actual) === sourceFile(override.source);
}

/** The original text without GUI overrides. A node that someone rewrote after the override is treated as having that value as its original text */
export function originalText(mount: Mount, nodes: Text[]) {
  return nodes
    .map((node) => {
      const state = mount.texts.get(node);
      return state && node.data === state.applied ? state.original : node.data;
    })
    .join('');
}

/**
 * The Text nodes of an element that has no child elements and only text.
 * Returns null for elements that mix child elements and text, or that have no text, since they cannot be edited.
 * Whether an element is editable is decided by the original text, not the overridden value (entering whitespace-only text does not change the result)
 */
export function leafTextNodes(element: Element, mount: Mount): Text[] | null {
  const nodes: Text[] = [];
  for (const child of element.childNodes) {
    if (child.nodeType === Node.ELEMENT_NODE) return null;
    if (child.nodeType === Node.TEXT_NODE) nodes.push(child as Text);
  }
  return originalText(mount, nodes).trim() ? nodes : null;
}

/**
 * Text is overridden by rewriting only Text.data. The nodes React holds are never replaced, so
 * re-rendering and unmounting keep working. If React changes the text of the same node, the
 * original text is considered changed and the override is dropped (the check in `apply`)
 */
function applyTexts(mount: Mount, desired: Map<Text, string>) {
  for (const [node, state] of mount.texts) {
    if (desired.has(node) && node.isConnected) continue;
    if (node.isConnected && node.data === state.applied) node.data = state.original;
    mount.texts.delete(node);
  }
  for (const [node, value] of desired) {
    const state = mount.texts.get(node);
    if (state && node.data === state.applied) state.applied = value;
    else mount.texts.set(node, { original: node.data, applied: value });
    if (node.data !== value) node.data = value;
  }
}

function apply(mount: Mount) {
  const overrides = parseDrafts(readStorage())[mount.storyId] ?? mount.saved;
  const unmatched: string[] = [];
  const staleText: string[] = [];
  const desired = new Map<Text, string>();
  const watched = new Set<Node>();

  const css = overrides
    .map((override) => {
      const element = findElement(mount.root, override.selector);
      if (!element || !matches(element, override)) {
        unmatched.push(override.selector);
        return '';
      }
      if (override.text) {
        const nodes = leafTextNodes(element, mount);
        nodes?.forEach((node) => watched.add(node));
        // Overriding an element whose original text differs would clobber unrelated text, so skip it
        if (
          nodes &&
          (override.textFrom === undefined || originalText(mount, nodes) === override.textFrom)
        ) {
          nodes.forEach((node, index) => desired.set(node, index === 0 ? override.text! : ''));
        } else {
          staleText.push(override.selector);
        }
      }
      return toCssRule(mount.storyId, override, (property, value) => CSS.supports(property, value));
    })
    .filter(Boolean)
    .join('\n');

  applyTexts(mount, desired);
  mount.watched = watched;
  if (mount.style.textContent !== css) mount.style.textContent = css;
  const key = JSON.stringify({ unmatched, staleText });
  const changed = key !== mount.status;
  mount.status = key;
  listener(mount, changed ? { unmatched, staleText } : undefined);
}

function readStorage() {
  try {
    return sessionStorage.getItem(DRAFT_KEY);
  } catch {
    return null;
  }
}

export const applyAll = () => mounts.forEach(apply);

window.addEventListener('storage', (event) => {
  if (event.key !== DRAFT_KEY) return;
  for (const mount of mounts.values()) if (!mount.gesture) setLive(mount, '');
  applyAll();
});

export function mountStory(root: HTMLElement, storyId: string, saved: ElementOverride[]) {
  mounts.get(root)?.dispose();
  // Clean up roots that are no longer on the docs page
  for (const mount of mounts.values()) if (!mount.root.isConnected) mount.dispose();

  const style = document.createElement('style');
  style.dataset.storyEditor = storyId;
  const live = document.createElement('style');
  live.dataset.storyEditorLive = storyId;
  // Between `!important` rules of the same specificity the later one wins, so live goes after style
  document.head.append(style, live);
  root.setAttribute(ROOT_ATTR, storyId);

  // Rendering happens after beforeEach, so watch DOM changes and re-apply. The body is observed to catch portals too.
  // A text override also triggers notifications for its own writes, but nothing is written when the value is the same, so it does not loop
  const observer = new MutationObserver((records) => {
    const relevant = records.some((r) => r.type !== 'characterData' || mount.watched.has(r.target));
    if (relevant) apply(mount);
  });
  const mount: Mount = {
    storyId,
    root,
    saved,
    style,
    live,
    gesture: false,
    texts: new Map(),
    watched: new Set(),
    dispose: () => {
      if (mounts.get(root) !== mount) return;
      observer.disconnect();
      applyTexts(mount, new Map());
      clearTimeout(mount.liveTimer);
      style.remove();
      live.remove();
      root.removeAttribute(ROOT_ATTR);
      mounts.delete(root);
    },
  };
  mounts.set(root, mount);
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  apply(mount);
  mountedListener(mount);
  return mount.dispose;
}
