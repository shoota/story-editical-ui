import { DRAFT_KEY, parseDrafts, toCssRule } from '../shared/overrides.ts';
import { type ElementOverride, ROOT_ATTR, SOURCE_ATTR } from '../shared/protocol.ts';

export interface Mount {
  storyId: string;
  root: HTMLElement;
  saved: ElementOverride[];
  style: HTMLStyleElement;
  unmatched?: string;
  dispose: () => void;
}

export const mounts = new Map<HTMLElement, Mount>();

type Listener = (mount: Mount, unmatched: string[] | undefined) => void;
let listener: Listener = () => {};
export const onApplied = (next: Listener) => {
  listener = next;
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

/** 構造が変わって別の要素を指すようになった override は適用しない */
function matches(element: Element, override: ElementOverride) {
  if (element.localName !== override.tag) return false;
  const actual = element.getAttribute(SOURCE_ATTR);
  if (!actual || !override.source) return true;
  return sourceFile(actual) === sourceFile(override.source);
}

function apply(mount: Mount) {
  const overrides = parseDrafts(readStorage())[mount.storyId] ?? mount.saved;
  const unmatched: string[] = [];
  const css = overrides
    .map((override) => {
      const element = findElement(mount.root, override.selector);
      if (!element || !matches(element, override)) {
        unmatched.push(override.selector);
        return '';
      }
      return toCssRule(mount.storyId, override, (property, value) => CSS.supports(property, value));
    })
    .filter(Boolean)
    .join('\n');

  if (mount.style.textContent !== css) mount.style.textContent = css;
  const key = JSON.stringify(unmatched);
  const changed = key !== mount.unmatched;
  mount.unmatched = key;
  listener(mount, changed ? unmatched : undefined);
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
  if (event.key === DRAFT_KEY) applyAll();
});

export function mountStory(root: HTMLElement, storyId: string, saved: ElementOverride[]) {
  mounts.get(root)?.dispose();
  // docs ページから外れた root を掃除する
  for (const mount of mounts.values()) if (!mount.root.isConnected) mount.dispose();

  const style = document.createElement('style');
  style.dataset.storyEditor = storyId;
  document.head.append(style);
  root.setAttribute(ROOT_ATTR, storyId);

  // 描画は beforeEach の後に起きるので、DOM の変化を見て適用し直す。portal も拾うため body を監視する
  const observer = new MutationObserver(() => apply(mount));
  const mount: Mount = {
    storyId,
    root,
    saved,
    style,
    dispose: () => {
      if (mounts.get(root) !== mount) return;
      observer.disconnect();
      style.remove();
      root.removeAttribute(ROOT_ATTR);
      mounts.delete(root);
    },
  };
  mounts.set(root, mount);
  observer.observe(document.body, { childList: true, subtree: true });
  apply(mount);
  return mount.dispose;
}
