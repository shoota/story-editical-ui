import {
  isEmptyMedia,
  MEDIA_KEYS,
  type MediaEmulation,
  type MediaKey,
  type MediaReal,
  type MediaReport,
} from '../shared/media.ts';
import { createMediaRewriter } from '../shared/media-rewriter.ts';
import { mediaOriginals, walkStyleSheets } from './stylesheets.ts';

// Answering the media queries that ask about the user's preferences (feature `mediaEmulation`).
//
// The text of a media query is rewritten in place (`MediaList.mediaText`): each test of
// `prefers-color-scheme`, `prefers-reduced-motion` or `forced-colors` that the emulation decides
// becomes a test that is always true or always false (`shared/media.ts`), and the browser
// evaluates the new text at once. Nothing is added to the page and no node or attribute is
// written, so no observer of the page sees it. The text each query had is kept
// (`mediaOriginals`), so that it can be put back, and so that what reports the page's queries
// (the breakpoints, the themes, the labels of a rule's context) never sees the constants. What
// is kept and what is put back is `shared/media-rewriter.ts`; this file walks the page.
//
// Rewritten: `@media` rules wherever they are (in `@layer`, `@supports`, `@container`, in a
// nested rule), `@import` rules, and the `media` of a `<link>` or `<style>` (the sheet's own
// media list), on every sheet that the walk reads, a disabled one too (so that it is not left
// with the last emulation's text when the page enables it). Not rewritten: script that calls
// `matchMedia`, `<picture>` and `<source media>`, sheets in a shadow root.

/** Media queries rewritten at most; a page with more keeps the rest as it wrote them, and the report says so */
const MAX_REWRITES = 20_000;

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

/** Whether a sheet, or the one that imported it, is switched off: its queries are the page's, not in force */
function isDisabled(sheet: CSSStyleSheet | null): boolean {
  for (let at = sheet; at; at = at.parentStyleSheet) if (at.disabled) return true;
  return false;
}

export function createMediaEmulator() {
  const rewriter = createMediaRewriter({
    originals: mediaOriginals,
    // A text that the browser would not take is kept as written but never matches: it is not what was asked for
    accepts: (text) => window.matchMedia(text).media !== 'not all',
  });

  /**
   * Makes the page's media queries answer `emulation`, and nothing else: the same call again (after
   * a stylesheet came in, after HMR) writes what is missing and keeps what is there
   */
  const apply = (emulation: MediaEmulation): MediaReport => {
    // Starting from the page's own text: what was written for another emulation is not built on
    if (isEmptyMedia(emulation)) rewriter.clear();

    const named: Record<MediaKey, number> = { scheme: 0, motion: 0, forced: 0 };
    let changed = 0;
    let skipped = 0;
    // Lists that hold an answer now, in any sheet: the limit is on what is written, not on what is counted
    let held = 0;

    const visitList = (list: MediaList, sheet: CSSStyleSheet | null) => {
      const { named: names, outcome } = rewriter.visit(list, emulation, held < MAX_REWRITES);
      if (outcome === 'changed') held++;
      // A sheet that is switched off applies nothing: it is answered, and not counted
      if (isDisabled(sheet)) return;
      for (const key of names) named[key]++;
      if (outcome === 'changed') changed++;
      else if (outcome === 'skipped') skipped++;
    };

    const { unreadable, tooDeep } = walkStyleSheets(
      {
        sheet: (sheet) => visitList(sheet.media, sheet),
        importRule: (rule) => visitList(rule.media, rule.parentStyleSheet),
        group: (rule) => {
          if (rule instanceof CSSMediaRule) visitList(rule.media, rule.parentStyleSheet);
        },
      },
      { disabled: true },
    );
    return { emulation, real: readReal(), named, changed, skipped, unreadable, tooDeep };
  };

  return { apply, clear: rewriter.clear };
}

export type MediaEmulator = ReturnType<typeof createMediaEmulator>;
