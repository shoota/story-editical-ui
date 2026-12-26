import { MAX_NODES, type StressMode, stressText } from '../shared/stress.ts';
import { ageOf, GRACE_MS, isRendered } from './frameHold.ts';

// Replaces the text of the page in a frame of the content stress view, and keeps it replaced. The
// text is the page's own and so is untrusted: it only goes through `stressText` (a pure function of
// a bounded string) and back into the same `Text` node as `data`, never as markup. No node is
// added, removed or moved, because the story's framework owns them.

/**
 * More writes than this in `BURST_MS` and the page is let alone: a page that rewrites thousands
 * of texts on every frame is not followed for ever. A page that re-renders now and then is never
 * near it
 */
const MAX_WRITES = 20_000;
const BURST_MS = 2000;
/** A text that the page rewrites more often than this within `BURST_MS` is left as the page has it */
const MAX_REWRITES = 50;
/** One slice of writing takes about this long, and the rest waits for a task of its own (the frames share the manager's thread) */
const SLICE_MS = 25;

const ELEMENT = 1;
const TEXT = 3;
/** Elements whose text is not shown text */
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'TEXTAREA', 'TITLE']);

/** Storybook's own pages (preparing, no preview, error), its docs root and its highlights layer */
const isChrome = (element: Element) =>
  element.parentElement?.tagName === 'BODY' &&
  (element.classList.contains('sb-wrapper') ||
    element.id === 'storybook-docs' ||
    element.id === 'storybook-highlights-root');

const isSkipped = (element: Element) =>
  SKIP_TAGS.has(element.tagName.toUpperCase()) || isChrome(element);

/** Whether the node is in the body, and not in anything that is skipped */
function inScope(node: Node, body: HTMLElement): boolean {
  let element: Element | null = node.nodeType === ELEMENT ? (node as Element) : node.parentElement;
  while (element && element !== body) {
    if (isSkipped(element)) return false;
    element = element.parentElement;
  }
  return element === body;
}

/** The text nodes under a node (or the node itself), in document order, at most `limit` */
function textNodesOf(root: Node, body: HTMLElement, limit: number): Text[] {
  const out: Text[] = [];
  if (limit <= 0) return out;
  if (root.nodeType === TEXT) {
    if (inScope(root, body)) out.push(root as Text);
    return out;
  }
  if (root.nodeType !== ELEMENT || !inScope(root, body)) return out;
  // 1 | 4: elements and text; a skipped element is rejected with its whole subtree
  const walker = body.ownerDocument.createTreeWalker(root, 5, {
    acceptNode: (node) => (node.nodeType === TEXT ? 1 : isSkipped(node as Element) ? 2 : 3),
  });
  for (let node = walker.nextNode(); node && out.length < limit; node = walker.nextNode()) {
    out.push(node as Text);
  }
  return out;
}

export interface Stress {
  stop: () => void;
  /** Whether the first pass has been made since the story rendered */
  applied: () => boolean;
  /** How many texts of the page are replaced now */
  replaced: () => number;
  /** Whether the page changed its text so fast that the view stopped following it */
  stopped: () => boolean;
  /** Whether the page has more text nodes than are handled, so that the last ones are as they were */
  limited: () => boolean;
  /** How many texts the page rewrites so often that they are left as the page has them */
  held: () => number;
}

/**
 * Replaces the text of the page of a frame once the story has rendered, and again for each text
 * that comes in or changes later. A text the page writes is told from one this wrote by what is
 * in the node: the page's own text is the new original. The writes are made in slices, so that a
 * page with a great deal of text, or with text that is very long, never holds the manager's
 * thread for more than a moment
 */
export function stressFrame(win: Window, mode: StressMode): Stress {
  const doc = win.document;
  // What was written into each node, so that the page's own writes are told from ours
  const shown = new WeakMap<Text, string>();
  // How often the page put its own text back over ours, and the texts it does that to too often
  const rewrites = new WeakMap<Text, { from: number; n: number }>();
  const held = new WeakSet<Text>();
  let heldCount = 0;
  let applied = false;
  let gaveUp = false;
  let limited = false;
  // The writes of the window that is being counted, and whether the window before was over the
  // limit. A page that brings in a great deal of text at once (its content in two chunks, a table
  // that is fetched) is over the limit in one window and quiet in the next, and is followed; one
  // that keeps rewriting is over it in two, and is let alone
  let writes = 0;
  let burstFrom = performance.now();
  let overBefore = false;
  // Whether the count of replaced texts has to be made again
  let dirty = true;
  let counted = 0;

  let observer: MutationObserver | undefined;
  // The text nodes that wait to be written, and the one that is next
  let queue: Text[] = [];
  let at = 0;
  let draining: ReturnType<typeof setTimeout> | undefined;

  const write = (node: Text, now: number) => {
    if (held.has(node)) return;
    const data = node.data;
    const mine = shown.get(node);
    if (mine === data) return;
    if (mine !== undefined) {
      // The page changed what was written here. A page that does it again and again, as one
      // that puts its own text back does, is not followed on that text
      let record = rewrites.get(node);
      if (!record || now - record.from > BURST_MS) {
        record = { from: now, n: 0 };
        rewrites.set(node, record);
      }
      if (++record.n > MAX_REWRITES) {
        held.add(node);
        heldCount++;
        shown.delete(node);
        return;
      }
    }
    const out = stressText(mode, data);
    if (out === data) {
      shown.delete(node);
      return;
    }
    node.data = out;
    shown.set(node, out);
    writes++;
  };

  const giveUp = () => {
    gaveUp = true;
    observer?.disconnect();
    queue = [];
    at = 0;
  };

  const count = (now: number) => {
    if (now - burstFrom > BURST_MS) {
      overBefore = writes > MAX_WRITES;
      burstFrom = now;
      writes = 0;
    } else if (writes > MAX_WRITES && overBefore) giveUp();
  };

  const drain = () => {
    draining = undefined;
    if (gaveUp) return;
    try {
      const started = performance.now();
      while (at < queue.length) {
        write(queue[at++] as Text, started);
        // The clock is read after every text: one text can be 20,000 letters, and a few of them
        // in a row are a long time
        if (performance.now() - started > SLICE_MS) break;
      }
      dirty = true;
      if (at < queue.length) draining = setTimeout(drain, 0);
      else {
        queue = [];
        at = 0;
      }
      count(performance.now());
    } catch {
      // A page that cannot be written to keeps what it has
    }
  };

  /** The text nodes under the roots go to the queue, at most `MAX_NODES` waiting at once */
  const pass = (roots: Node[]) => {
    try {
      const body = doc.body;
      if (!body) return;
      let room = MAX_NODES - (queue.length - at);
      const found: Text[] = [];
      for (const root of roots) {
        if (room <= 0) break;
        const nodes = textNodesOf(root, body, room);
        for (const node of nodes) found.push(node);
        room -= nodes.length;
      }
      if (room <= 0) limited = true;
      if (found.length === 0) return;
      queue = at >= queue.length ? found : queue.slice(at).concat(found);
      at = 0;
      draining ??= setTimeout(drain, 0);
    } catch {
      // A page that cannot be read keeps what it has
    }
  };
  const first = () => {
    try {
      if (applied || gaveUp || !isRendered(win) || !doc.body) return;
      pass([doc.body]);
      applied = true;
    } catch {
      // A page that cannot say whether it has rendered is tried again at the next change
    }
  };

  // What the page changed since the last write, and whether there is too much of it to list. The
  // writes are made in a task of their own, never inside the callback: whatever else watches the
  // page (the addon's own unsaved edits in the preview, for one) has seen the page's text by then,
  // and an edit that is applied to a text is not refused for a text that is no longer the page's
  let pending = new Set<Node>();
  let everything = false;
  let later: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    later = undefined;
    if (gaveUp) return;
    if (!applied) {
      first();
      // The first pass took the whole body, so what was listed before it is done
      if (applied) {
        pending = new Set();
        everything = false;
      }
      return;
    }
    const roots = everything && doc.body ? [doc.body] : [...pending];
    pending = new Set();
    everything = false;
    pass(roots);
  };

  first();
  // The manager's own observer, not the frame's: nothing of the page is called to watch the page
  observer = new MutationObserver((records) => {
    if (gaveUp) return;
    dirty = true;
    for (const record of records) {
      if (everything) break;
      const nodes = record.type === 'characterData' ? [record.target] : [...record.addedNodes];
      for (const node of nodes) {
        if (pending.size >= MAX_NODES) {
          everything = true;
          pending = new Set();
          break;
        }
        pending.add(node);
      }
    }
    later ??= setTimeout(flush, 0);
  });
  observer.observe(doc, { subtree: true, childList: true, characterData: true });
  // A portal-only story changes nothing in the root, and may change nothing at all after it loads
  const timer = setTimeout(first, Math.max(0, GRACE_MS - ageOf(win)) + 100);

  return {
    stop: () => {
      observer?.disconnect();
      clearTimeout(timer);
      clearTimeout(later);
      clearTimeout(draining);
      queue = [];
      at = 0;
    },
    applied: () => applied,
    replaced: () => {
      if (!dirty) return counted;
      dirty = false;
      try {
        const body = doc.body;
        counted = body
          ? textNodesOf(body, body, MAX_NODES).filter(
              (node) => shown.has(node) && shown.get(node) === node.data,
            ).length
          : 0;
      } catch {
        counted = 0;
      }
      return counted;
    },
    stopped: () => gaveUp,
    limited: () => limited,
    held: () => heldCount,
  };
}
