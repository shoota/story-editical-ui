import {
  MAX_MEDIA_TEXT,
  type MediaEmulation,
  type MediaKey,
  namedFeatures,
  rewriteMediaText,
} from './media.ts';

// What the emulation of media preferences (feature `mediaEmulation`) does to one media list, with
// no DOM in it: a list is anything with a `mediaText` that can be written, so that the rules about
// what is kept, what is put back and what is left alone can be tested without a browser. The
// preview (`preview/media.ts`) walks the page's style sheets and hands each list to `visit`.

export interface ListLike {
  mediaText: string;
}

/** What the readers of the page's queries ask for: the text the page wrote, and the text that was put in its place */
export interface Original {
  original: string;
  written: string;
}

/**
 * The text of a media list as the page wrote it. While our text is in place that is the text kept;
 * a text that the page has written since (or a list that was never rewritten) is its own
 */
export function originalTextOf(originals: WeakMap<ListLike, Original>, list: ListLike): string {
  const kept = originals.get(list);
  return kept !== undefined && list.mediaText === kept.written ? kept.original : list.mediaText;
}

interface Held extends Original {
  /** The text asked for (the browser may have stored it in another form: `written`) */
  requested: string;
  ref: WeakRef<ListLike>;
}

export type Outcome = 'none' | 'changed' | 'skipped';

export interface Visit {
  /** The features the page's own text of the list names */
  named: MediaKey[];
  /**
   * `changed`: the list now holds the emulation's answer. `skipped`: it names a feature that is
   * emulated and was left (or put back) as the page wrote it. `none`: nothing to do
   */
  outcome: Outcome;
}

export function createMediaRewriter(options: {
  /** Read by whatever reports the page's queries, so that it never sees a constant */
  originals: WeakMap<ListLike, Original>;
  /** Whether the browser took a text as a media query (it keeps one it does not understand, and it never matches) */
  accepts: (text: string) => boolean;
}) {
  const { originals, accepts } = options;
  const records = new WeakMap<ListLike, Held>();
  /** The lists that hold our text, weakly, so that a sheet that went away is not kept alive */
  const touched = new Set<WeakRef<ListLike>>();

  const drop = (list: ListLike) => {
    const record = records.get(list);
    if (record) touched.delete(record.ref);
    records.delete(list);
    originals.delete(list);
  };

  /** Puts the page's text back, unless the page has written another since */
  const restore = (list: ListLike) => {
    const record = records.get(list);
    if (record && list.mediaText === record.written) list.mediaText = record.original;
    drop(list);
  };

  /** Puts every list back as the page wrote it */
  const clear = () => {
    for (const ref of [...touched]) {
      const list = ref.deref();
      if (list) restore(list);
      else touched.delete(ref);
    }
  };

  /**
   * Makes one list answer `emulation`. `canWrite` is false once the limit of rewrites is spent: a
   * list that holds the answer already stays, one that needs a new text is put back and skipped
   */
  const visit = (list: ListLike, emulation: MediaEmulation, canWrite: boolean): Visit => {
    const record = records.get(list);
    const current = list.mediaText;
    let original = current;
    if (record) {
      if (current === record.written) original = record.original;
      // The page wrote a text of its own over ours: that one is the original now
      else drop(list);
    }
    const named = namedFeatures(original);
    // Nothing here is about a feature that is emulated: the page's text is what it is
    if (!named.some((key) => emulation[key] !== undefined)) {
      if (records.has(list)) restore(list);
      return { named, outcome: 'none' };
    }
    if (original.length > MAX_MEDIA_TEXT) return { named, outcome: 'skipped' };
    const next = rewriteMediaText(original, emulation);
    if (next === undefined) {
      // Names a feature that is emulated only in a form that is not decided (a value it does not have)
      if (records.has(list)) restore(list);
      return { named, outcome: 'none' };
    }
    // A record is kept only while our text is in place (a page's own text drops it above)
    const kept = records.get(list);
    if (kept && kept.requested === next) return { named, outcome: 'changed' };
    if (!canWrite) {
      if (kept) restore(list);
      return { named, outcome: 'skipped' };
    }
    list.mediaText = next;
    const written = list.mediaText;
    if (!accepts(written)) {
      list.mediaText = original;
      drop(list);
      return { named, outcome: 'skipped' };
    }
    const ref = kept?.ref ?? new WeakRef(list);
    records.set(list, { original, requested: next, written, ref });
    touched.add(ref);
    originals.set(list, { original, written });
    return { named, outcome: 'changed' };
  };

  return {
    visit,
    clear,
    /** Lists that hold our text now (a count, for tests) */
    held: () => touched.size,
  };
}

export type MediaRewriter = ReturnType<typeof createMediaRewriter>;
