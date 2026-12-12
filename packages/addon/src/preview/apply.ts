import { DRAFT_KEY, parseDrafts, toCssRule } from '../shared/overrides.ts';
import { type ElementOverride, ROOT_ATTR, SOURCE_ATTR } from '../shared/protocol.ts';

/** 文言を上書きした Text ノード 1 つ分。元の文字列を覚えておき、取り消したときに戻す */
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
   * ドラッグ中など、確定前の見た目を出す一時的なスタイル。要素の属性やインライン style は触らない。
   * 確定した編集が下書きとして届いたら（`storage` イベント）取り除く
   */
  live: HTMLStyleElement;
  /** ドラッグなどの操作中は、live を取り除かない */
  gesture: boolean;
  liveTimer?: ReturnType<typeof setTimeout>;
  texts: Map<Text, TextState>;
  /** 文言を上書きする要素の Text ノード。これ以外の文字列の更新では再適用しない */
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

/** 確定前の見た目を出す。undefined で取り除く */
export function setLive(mount: Mount, css: string) {
  clearTimeout(mount.liveTimer);
  if (mount.live.textContent !== css) mount.live.textContent = css;
}

/** 操作が終わったあと、確定した編集が下書きとして届くまで live を残す。届かなかった場合のために期限を付ける */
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

/** 構造が変わって別の要素を指すようになった override は適用しない */
function matches(element: Element, override: ElementOverride) {
  if (element.localName !== override.tag) return false;
  const actual = element.getAttribute(SOURCE_ATTR);
  if (!actual || !override.source) return true;
  return sourceFile(actual) === sourceFile(override.source);
}

/** GUI の上書きを除いた、元の文言。上書き後に誰かが書き換えたノードは、その値を元の文言とみなす */
export function originalText(mount: Mount, nodes: Text[]) {
  return nodes
    .map((node) => {
      const state = mount.texts.get(node);
      return state && node.data === state.applied ? state.original : node.data;
    })
    .join('');
}

/**
 * 子要素を持たず、文字列だけを持つ要素の Text ノード。
 * 子要素と文字列が混ざった要素や、文言のない要素は編集できないので null。
 * 編集できるかは、上書き後の値ではなく元の文言で決める（空白だけの文言を入れても判定が変わらない）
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
 * 文言は Text.data だけを書き換える。React が保持しているノードそのものは置き換えないので、
 * 再描画や unmount を壊さない。React が同じノードの文字列を変えた場合は、元の文言が変わったと
 * みなして上書きをやめる（`apply` の照合）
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
        // 元の文言が違う要素に上書きすると、別の文章を壊してしまうので適用しない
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
  // docs ページから外れた root を掃除する
  for (const mount of mounts.values()) if (!mount.root.isConnected) mount.dispose();

  const style = document.createElement('style');
  style.dataset.storyEditor = storyId;
  const live = document.createElement('style');
  live.dataset.storyEditorLive = storyId;
  // 同じ詳細度の `!important` どうしでは後ろが勝つので、live は style の後に置く
  document.head.append(style, live);
  root.setAttribute(ROOT_ATTR, storyId);

  // 描画は beforeEach の後に起きるので、DOM の変化を見て適用し直す。portal も拾うため body を監視する。
  // 文言の上書きは自分の書き込みでも通知が来るが、値が同じなら何も書かないので繰り返さない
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
