import {
  isEmptyMedia,
  MAX_MEDIA_TEXT,
  MEDIA_KEYS,
  type MediaEmulation,
  type MediaKey,
  type MediaReal,
  type MediaReport,
  namedFeatures,
  rewriteMediaText,
} from '../shared/media.ts';
import { mediaOriginals, walkStyleSheets } from './stylesheets.ts';

// Answering the media queries that ask about the user's preferences (feature `mediaEmulation`).
//
// The text of a media query is rewritten in place (`MediaList.mediaText`): each test of
// `prefers-color-scheme`, `prefers-reduced-motion` or `forced-colors` that the emulation decides
// becomes a test that is always true or always false (`shared/media.ts`), and the browser
// evaluates the new text at once. Nothing is added to the page and no node or attribute is
// written, so no observer of the page sees it. The text each query had is kept
// (`mediaOriginals`), so that it can be put back, and so that what reports the page's queries
// (the breakpoints, the themes, the labels of a rule's context) never sees the constants.
//
// Rewritten: `@media` rules wherever they are (in `@layer`, `@supports`, `@container`, in a
// nested rule), `@import` rules, and the `media` of a `<link>` or `<style>` (the sheet's own
// media list), on every sheet that the walk reads. Not rewritten: script that calls
// `matchMedia`, `<picture>` and `<source media>`, sheets in a shadow root.

/** Media queries rewritten at most; a page with more keeps the rest as it wrote them, and the report says so */
const MAX_REWRITES = 20_000;

interface Written {
  original: string;
  /** The text asked for, and the text the browser reports after it took it */
  requested: string;
  written: string;
}

const REAL_QUERIES: Record<MediaKey, [query: string, value: string, otherwise: string]> = {
  scheme: ['(prefers-color-scheme: dark)', 'dark', 'light'],
  motion: ['(prefers-reduced-motion: reduce)', 'reduce', 'no-preference'],
  forced: ['(forced-colors: active)', 'active', 'none'],
};

/** What the browser prefers: `matchMedia` of a query text is not touched by what is written into the sheets */
function readReal(): MediaReal {
  const real: Record<string, string> = {};
  for (const key of MEDIA_KEYS) {
    const [query, value, otherwise] = REAL_QUERIES[key];
    real[key] = window.matchMedia(query).matches ? value : otherwise;
  }
  return real as MediaReal;
}

export function createMediaEmulator() {
  const records = new WeakMap<MediaList, Written>();
  /** Every list that has been rewritten, to put back; weak, so that a sheet that went away is not kept */
  const touched = new Set<WeakRef<MediaList>>();

  const restoreList = (list: MediaList) => {
    const record = records.get(list);
    // A text that the page has changed since is the page's, and stays
    if (record && list.mediaText === record.written) list.mediaText = record.original;
    records.delete(list);
    mediaOriginals.delete(list);
  };

  /** Puts every query back as the page wrote it */
  const clear = () => {
    for (const ref of touched) {
      const list = ref.deref();
      if (list) restoreList(list);
    }
    touched.clear();
  };

  /**
   * Makes the page's media queries answer `emulation`, and nothing else: the same call again (after
   * a stylesheet came in, after HMR) writes what is missing and keeps what is there
   */
  const apply = (emulation: MediaEmulation): MediaReport => {
    for (const ref of touched) if (!ref.deref()) touched.delete(ref);
    // Starting from the page's own text every time: what was written for another emulation is not built on
    if (isEmptyMedia(emulation)) clear();

    const named: Record<MediaKey, number> = { scheme: 0, motion: 0, forced: 0 };
    let changed = 0;
    let skipped = 0;

    const visitList = (list: MediaList) => {
      const record = records.get(list);
      const current = list.mediaText;
      let original = current;
      if (record) {
        if (current === record.written) original = record.original;
        else {
          // The page wrote a text of its own over ours: that one is the original now
          records.delete(list);
          mediaOriginals.delete(list);
        }
      }
      const names = namedFeatures(original);
      if (names.length === 0) return;
      for (const key of names) named[key]++;
      if (isEmptyMedia(emulation)) return;
      if (original.length > MAX_MEDIA_TEXT) {
        skipped++;
        return;
      }
      const next = rewriteMediaText(original, emulation);
      if (next === undefined) {
        // Names a feature that is not emulated: it is as the page wrote it
        if (records.has(list)) restoreList(list);
        return;
      }
      const kept = records.get(list);
      if (kept && kept.requested === next && current === kept.written) {
        changed++;
        return;
      }
      if (changed >= MAX_REWRITES) {
        skipped++;
        return;
      }
      list.mediaText = next;
      const written = list.mediaText;
      // A text that the browser would not take is kept as written but never matches: it is not what was asked for
      if (window.matchMedia(written).media === 'not all') {
        list.mediaText = original;
        records.delete(list);
        mediaOriginals.delete(list);
        skipped++;
        return;
      }
      records.set(list, { original, requested: next, written });
      mediaOriginals.set(list, original);
      touched.add(new WeakRef(list));
      changed++;
    };

    const { unreadable, tooDeep } = walkStyleSheets({
      sheet: (sheet) => visitList(sheet.media),
      importRule: (rule) => visitList(rule.media),
      group: (rule) => {
        if (rule instanceof CSSMediaRule) visitList(rule.media);
      },
    });
    return { emulation, real: readReal(), named, changed, skipped, unreadable, tooDeep };
  };

  return { apply, clear };
}

export type MediaEmulator = ReturnType<typeof createMediaEmulator>;
