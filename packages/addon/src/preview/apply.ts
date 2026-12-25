import { normalizeClasses } from '../shared/classes.ts';
import { selectorNode } from '../shared/design.ts';
import { DRAFT_KEY, parseDrafts, toCssRule } from '../shared/overrides.ts';
import { nodeOf } from './design/node.ts';
import { type ElementOverride, ROOT_ATTR, SOURCE_ATTR } from '../shared/protocol.ts';

/** One Text node whose text was overridden. Remembers the original string so it can be restored on undo */
interface TextState {
  original: string;
  applied: string;
}

/**
 * What the GUI changed on one element's `class` list, so it can be put back exactly. `written` is
 * the attribute as we left it: if it is different the next time we look, the framework (or anyone)
 * rewrote it, and what is there then is the new original.
 */
interface ClassState {
  added: Set<string>;
  removed: Set<string>;
  /** The `class` attribute before we touched it (null: the element had none) */
  original: string | null;
  written: string | null;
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
  /** Elements whose classes the GUI has changed */
  classes: Map<Element, ClassState>;
  /** Elements that have a class override. Only these are watched for `class` changes */
  classTargets: Set<Element>;
  /** Watches `classTargets` (nothing while no element has a class override) */
  classObserver: MutationObserver;
  /** Re-applies triggered by `class` changes in the current second, to stop a tug of war */
  classChurn: { since: number; count: number };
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

let beforeApply: (root: HTMLElement) => void = () => {};
/** A hook that runs before overrides are looked up, for markup the editor itself adds to the page */
export const onBeforeApply = (next: (root: HTMLElement) => void) => {
  beforeApply = next;
};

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
function matches(element: Element, override: ElementOverride, root: Element) {
  if (element.localName !== override.tag) return false;
  // On a design page a selector starts at a node's element. When the path from it now leads to an
  // element of another node (the page changed and positions moved), the edit is not for that one
  const anchor = selectorNode(override.selector);
  if (anchor && nodeOf(element, root) !== anchor) return false;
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

const CLASS_CHURN_LIMIT = 200;

// `getAttribute` rather than `className`, which is not a string on SVG elements
const classAttribute = (element: Element) => element.getAttribute('class');

/**
 * The classes the component rendered on `element`: what it has now, without the ones the GUI added
 * and with the ones the GUI removed. Used for the inspector, so a removed class stays visible
 * (and can be put back) instead of vanishing.
 */
export function originalClasses(mount: Mount, element: Element): string[] {
  const state = mount.classes.get(element);
  const current = [...element.classList];
  if (!state || classAttribute(element) !== state.written) return current;
  return [...current.filter((name) => !state.added.has(name)), ...state.removed];
}

/**
 * Adds and removes classes with `classList`, remembering what was changed. React only writes
 * `className` when the prop changes, so a removal stays put until then, and then the observer
 * calls this again; an addition is written again after a re-render that replaced the attribute.
 * What is no longer wanted is put back, down to the exact attribute when nothing is left to change.
 */
function applyClasses(mount: Mount, desired: Map<Element, { add: string[]; remove: string[] }>) {
  for (const [element, state] of mount.classes) {
    if (!element.isConnected) {
      mount.classes.delete(element);
      continue;
    }
    const want = desired.get(element);
    // Someone else changed the attribute since we wrote it
    if (classAttribute(element) !== state.written) {
      // Our additions are all still there and none of our removals came back: the page changed other
      // classes on top of ours (`classList.toggle('open')`), so keep tracking and undo name by name.
      // Anything else (a framework writing `className` again, which has no reason to contain our
      // additions) means what is there now is the component's new rendering, and the new original
      const now = element.classList;
      const survived =
        state.added.size > 0 &&
        [...state.added].every((name) => now.contains(name)) &&
        [...state.removed].every((name) => !now.contains(name));
      if (!survived) {
        state.added.clear();
        state.removed.clear();
        state.original = classAttribute(element);
      }
    }
    for (const name of state.added) {
      if (want?.add.includes(name)) continue;
      element.classList.remove(name);
      state.added.delete(name);
    }
    for (const name of state.removed) {
      if (want?.remove.includes(name)) continue;
      element.classList.add(name);
      state.removed.delete(name);
    }
    if (!want && state.added.size === 0 && state.removed.size === 0) {
      restoreAttribute(element, state);
      mount.classes.delete(element);
    }
  }
  for (const [element, want] of desired) {
    let state = mount.classes.get(element);
    if (!state) {
      const original = classAttribute(element);
      state = { added: new Set(), removed: new Set(), original, written: original };
    }
    for (const name of want.add) {
      if (element.classList.contains(name)) continue;
      element.classList.add(name);
      state.added.add(name);
    }
    for (const name of want.remove) {
      if (!element.classList.contains(name)) continue;
      element.classList.remove(name);
      state.removed.add(name);
    }
    if (state.added.size === 0 && state.removed.size === 0) {
      restoreAttribute(element, state);
      mount.classes.delete(element);
    } else {
      state.written = classAttribute(element);
      mount.classes.set(element, state);
    }
  }
}

/** Nothing is changed any more: put the attribute back as it was (it may have been absent or oddly spaced) */
function restoreAttribute(element: Element, state: ClassState) {
  const now = classAttribute(element);
  if (now === state.original) return;
  const same = (a: string | null, b: string | null) =>
    [...new Set((a ?? '').split(/\s+/).filter(Boolean))].sort().join(' ') ===
    [...new Set((b ?? '').split(/\s+/).filter(Boolean))].sort().join(' ');
  if (!same(now, state.original)) return;
  if (state.original === null) element.removeAttribute('class');
  else element.setAttribute('class', state.original);
}

function apply(mount: Mount) {
  beforeApply(mount.root);
  const overrides = parseDrafts(readStorage())[mount.storyId]?.overrides ?? mount.saved;
  const unmatched: string[] = [];
  const staleText: string[] = [];
  const desired = new Map<Text, string>();
  const watched = new Set<Node>();
  const desiredClasses = new Map<Element, { add: string[]; remove: string[] }>();

  const css = overrides
    .map((override) => {
      const element = findElement(mount.root, override.selector);
      if (!element || !matches(element, override, mount.root)) {
        unmatched.push(override.selector);
        return '';
      }
      // Drafts come from sessionStorage, so the names are checked again here
      const classes = normalizeClasses(override.classes);
      if (classes) {
        desiredClasses.set(element, { add: classes.add ?? [], remove: classes.remove ?? [] });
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
  applyClasses(mount, desiredClasses);
  watchClassTargets(mount, new Set([...desiredClasses.keys(), ...mount.classes.keys()]));
  mount.watched = watched;
  if (mount.style.textContent !== css) mount.style.textContent = css;
  const key = JSON.stringify({ unmatched, staleText });
  const changed = key !== mount.status;
  mount.status = key;
  listener(mount, changed ? { unmatched, staleText } : undefined);
}

/** Watches exactly the elements that have class changes, so a page without any pays nothing for it */
function watchClassTargets(mount: Mount, targets: Set<Element>) {
  const same =
    targets.size === mount.classTargets.size &&
    [...targets].every((el) => mount.classTargets.has(el));
  if (same) return;
  mount.classTargets = targets;
  mount.classObserver.disconnect();
  for (const element of targets) {
    mount.classObserver.observe(element, { attributes: true, attributeFilter: ['class'] });
  }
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
  // Our own `class` writes trigger this too, but nothing is written when it already matches. If
  // something else keeps writing the attribute back, give up for the rest of the second instead
  // of answering each write with another one forever
  const classObserver = new MutationObserver(() => {
    const now = performance.now();
    if (now - mount.classChurn.since > 1000) mount.classChurn = { since: now, count: 0 };
    if (++mount.classChurn.count > CLASS_CHURN_LIMIT) return;
    apply(mount);
  });
  const mount: Mount = {
    storyId,
    root,
    saved,
    style,
    live,
    gesture: false,
    texts: new Map(),
    classes: new Map(),
    classTargets: new Set(),
    classObserver,
    classChurn: { since: 0, count: 0 },
    watched: new Set(),
    dispose: () => {
      if (mounts.get(root) !== mount) return;
      observer.disconnect();
      classObserver.disconnect();
      applyTexts(mount, new Map());
      applyClasses(mount, new Map());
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
