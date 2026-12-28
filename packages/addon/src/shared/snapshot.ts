// Copying the canvas as a static snapshot (feature `htmlSnapshot`): the markup of what a story draws,
// with the styles it is drawn with written on each element, or the same drawn as a PNG. What reads
// the page is the preview (`preview/snapshot.ts`); what is decided without a page is here, so that
// it can be tested without one: which properties are copied, what a URL or an attribute may be,
// what a pseudo-element's content says, how big a PNG may be, and what the notes say.

/** The most characters of markup a snapshot may have (a larger page is refused, not cut) */
export const MAX_SNAPSHOT_HTML = 1_000_000;
/** The most elements a snapshot reads (styles are read for each of them) */
export const MAX_SNAPSHOT_ELEMENTS = 4_000;
/** The longest the reading may take before it stops */
export const SNAPSHOT_BUDGET_MS = 4_000;
/** The longest side of a PNG, in px of the page */
export const MAX_SNAPSHOT_SIDE = 8_000;
/** The most pixels of a PNG (a canvas that is bigger is refused by browsers, or by memory) */
export const MAX_SNAPSHOT_PIXELS = 16_000_000;
/** The longest address a canvas may be copied as (a data URL), in characters */
export const MAX_CANVAS_URL = 300_000;
export const MAX_SNAPSHOT_NOTES = 12;
export const MAX_SNAPSHOT_NOTE_CHARS = 240;

// ---- What is copied of the computed style --------------------------------------------------------

/** Properties that a child takes from its parent when it has no value of its own */
const INHERITED = [
  'color',
  'visibility',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'font-stretch',
  'font-variant-caps',
  'font-variant-numeric',
  'font-feature-settings',
  'font-variation-settings',
  'font-kerning',
  'line-height',
  'letter-spacing',
  'word-spacing',
  'text-align',
  'text-align-last',
  'text-indent',
  'text-transform',
  'text-shadow',
  'text-underline-offset',
  'text-wrap-style',
  'white-space',
  'word-break',
  'overflow-wrap',
  'hyphens',
  'tab-size',
  'direction',
  'writing-mode',
  'text-orientation',
  'list-style-type',
  'list-style-position',
  'list-style-image',
  'fill',
  'fill-opacity',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-dasharray',
  'stroke-dashoffset',
  'border-collapse',
  'border-spacing',
  'caption-side',
  'empty-cells',
  'accent-color',
  'color-scheme',
  'quotes',
  '-webkit-font-smoothing',
  'text-rendering',
] as const;

/** Properties that are the element's own: what a parent has says nothing about them */
const OWN = [
  'display',
  'position',
  'top',
  'right',
  'bottom',
  'left',
  'float',
  'clear',
  'z-index',
  'box-sizing',
  'width',
  'height',
  'min-width',
  'min-height',
  'max-width',
  'max-height',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'border-top-width',
  'border-right-width',
  'border-bottom-width',
  'border-left-width',
  'border-top-style',
  'border-right-style',
  'border-bottom-style',
  'border-left-style',
  'border-top-color',
  'border-right-color',
  'border-bottom-color',
  'border-left-color',
  'border-top-left-radius',
  'border-top-right-radius',
  'border-bottom-right-radius',
  'border-bottom-left-radius',
  'outline-width',
  'outline-style',
  'outline-color',
  'outline-offset',
  'overflow-x',
  'overflow-y',
  'text-overflow',
  'flex-direction',
  'flex-wrap',
  'flex-grow',
  'flex-shrink',
  'flex-basis',
  'order',
  'justify-content',
  'justify-items',
  'justify-self',
  'align-items',
  'align-self',
  'align-content',
  'row-gap',
  'column-gap',
  'grid-template-columns',
  'grid-template-rows',
  'grid-auto-flow',
  'grid-auto-columns',
  'grid-auto-rows',
  'grid-column-start',
  'grid-column-end',
  'grid-row-start',
  'grid-row-end',
  'column-count',
  'column-width',
  'column-rule-width',
  'column-rule-style',
  'column-rule-color',
  'background-color',
  'background-image',
  'background-size',
  'background-position',
  'background-repeat',
  'background-clip',
  'background-origin',
  'opacity',
  'box-shadow',
  'filter',
  'backdrop-filter',
  'mix-blend-mode',
  'transform',
  'transform-origin',
  'translate',
  'rotate',
  'scale',
  'vertical-align',
  'text-decoration-line',
  'text-decoration-style',
  'text-decoration-color',
  'text-decoration-thickness',
  'object-fit',
  'object-position',
  'aspect-ratio',
  'clip-path',
  'mask-image',
  'mask-size',
  'mask-position',
  'mask-repeat',
  'appearance',
  'table-layout',
  'unicode-bidi',
] as const;

/**
 * Properties whose initial value is the element's own `color` (`currentcolor`). The browser answers
 * with the color, so an element that has a color has seven values that say nothing more than it
 * does: they are not written when they are the element's color
 */
export const SNAPSHOT_CURRENT_COLOR: ReadonlySet<string> = new Set([
  'border-top-color',
  'border-right-color',
  'border-bottom-color',
  'border-left-color',
  'outline-color',
  'column-rule-color',
  'text-decoration-color',
]);

export interface SnapshotProperty {
  name: string;
  /** It is the parent's value unless the element says otherwise, so a child that has the parent's is not written */
  inherited: boolean;
}

export const SNAPSHOT_PROPERTIES: readonly SnapshotProperty[] = [
  ...OWN.map((name) => ({ name, inherited: false })),
  ...INHERITED.map((name) => ({ name, inherited: true })),
];

/**
 * The properties that `getComputedStyle` answers with the value the layout used, not the value
 * the style has: a width of `auto` comes back as `868px`, `1fr 1fr` as `181px 181px`, a margin of
 * `auto` as the px it took. Written as that, a snapshot would keep one width for ever, and a grid
 * with no template would have one. These are read as the style has them (`computedStyleMap`)
 */
export const SNAPSHOT_AS_STYLED: ReadonlySet<string> = new Set([
  'width',
  'height',
  'min-width',
  'min-height',
  'top',
  'right',
  'bottom',
  'left',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'grid-template-columns',
  'grid-template-rows',
  'transform',
  'transform-origin',
  'translate',
  'rotate',
  'scale',
  'line-height',
]);

// ---- Addresses -----------------------------------------------------------------------------------

export type UrlKind = 'link' | 'image';

const IMAGE_DATA = /^data:image\/(?:png|jpe?g|gif|webp|avif|bmp|svg\+xml|x-icon)[;,]/i;
const escapeUrl = (url: string) =>
  url.replace(
    /["'\\<>()\s]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`,
  );

/**
 * The address a snapshot may keep, or undefined when it may not. `base` is the address of the page
 * the snapshot was taken on: an address that points into that page (`#frag`) is kept as `#frag`.
 * A link may be http, https, mailto or tel; an image may be http, https or a data URL of an image
 * (never `javascript:`, `blob:`, `file:`, `data:text/html`, or a name that is not an address)
 */
export function safeUrl(raw: string, kind: UrlKind, base: string): string | undefined {
  const text = raw.trim();
  if (!text || text.length > 2_000_000) return undefined;
  let url: URL;
  try {
    url = new URL(text, base);
  } catch {
    return undefined;
  }
  let here: URL;
  try {
    here = new URL(base);
  } catch {
    return undefined;
  }
  if (url.hash && url.href.slice(0, -url.hash.length) === here.href.replace(/#.*$/, '')) {
    return url.hash;
  }
  if (url.protocol === 'http:' || url.protocol === 'https:') return url.href;
  if (kind === 'link' && (url.protocol === 'mailto:' || url.protocol === 'tel:')) return url.href;
  if (kind === 'image' && url.protocol === 'data:' && IMAGE_DATA.test(text)) return text;
  return undefined;
}

const URL_FUNCTION = /url\(\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^)"'\s]*)\s*\)/gi;
const FUNCTIONS_THAT_FETCH = /(?:^|[^a-z0-9_])(?:image-set|src|element|paint|cross-fade|image)\(/i;
const NEVER = /javascript:|vbscript:|expression\(|@import|<\/?script/i;

const unquote = (token: string) => {
  const quoted = token[0] === '"' || token[0] === "'";
  const inner = quoted ? token.slice(1, -1) : token;
  return inner.replace(/\\([0-9a-f]{1,6}\s?|[^0-9a-f])/gi, (_, escape: string) =>
    /^[0-9a-f]/i.test(escape)
      ? String.fromCodePoint(Number.parseInt(escape, 16) || 0xfffd)
      : escape,
  );
};

export interface CleanedValue {
  /** The value to write, or undefined when it is not written */
  value?: string;
  /** Why it is not written */
  dropped?: 'address' | 'function';
  /** How many http(s) addresses the value keeps: images that are loaded from where they are */
  external: number;
}

/**
 * A computed value that is fit to be written on an element: every `url()` is an address that
 * `safeUrl` keeps, and there is no function that fetches by another way (`image-set()`, `src()`,
 * `element()`, `paint()`); a value that has anything else is not written
 */
export function cleanCssValue(value: string, base: string): CleanedValue {
  let external = 0;
  let bad = false;
  const replaced = value.replace(URL_FUNCTION, (_, token: string) => {
    const kept = safeUrl(unquote(token), 'image', base);
    if (kept === undefined) {
      bad = true;
      return '';
    }
    if (/^https?:/i.test(kept)) external++;
    return `url("${escapeUrl(kept)}")`;
  });
  if (bad) return { dropped: 'address', external: 0 };
  // What is left of the value, once the urls are out: a function that names a resource some other
  // way, and what has no place in a value
  const rest = replaced.replace(/url\("[^"]*"\)/g, '');
  if (NEVER.test(rest) || FUNCTIONS_THAT_FETCH.test(rest)) {
    return { dropped: 'function', external: 0 };
  }
  return { value: replaced, external };
}

// ---- Attributes ----------------------------------------------------------------------------------

/** The attributes of an HTML element that are kept; everything else (classes, handlers, data) is not */
const HTML_ATTRIBUTES: ReadonlySet<string> = new Set([
  'id',
  'title',
  'lang',
  'dir',
  'alt',
  'type',
  'name',
  'value',
  'checked',
  'selected',
  'disabled',
  'readonly',
  'required',
  'placeholder',
  'for',
  'rows',
  'cols',
  'colspan',
  'rowspan',
  'span',
  'width',
  'height',
  'min',
  'max',
  'step',
  'maxlength',
  'minlength',
  'multiple',
  'open',
  'label',
  'role',
  'rel',
  'target',
  'datetime',
  'start',
  'reversed',
  'scope',
  'headers',
  'abbr',
]);

/** Which attributes of an SVG element are never kept (a handler, a style, a way to load) */
const SVG_NOT_KEPT =
  /^(?:on|style$|class$|src$|srcdoc$|data$|href$|xlink|xmlns|xml:|slot$|part$|is$)/i;

/**
 * Whether an element's attribute is kept. The URL attributes (`href`, `src`) are not decided here:
 * they are kept when `safeUrl` says so, and by the code that reads the element
 */
export function keepAttribute(name: string, svg: boolean): boolean {
  if (svg) return /^[A-Za-z][A-Za-z0-9-]*$/.test(name) && !SVG_NOT_KEPT.test(name);
  return HTML_ATTRIBUTES.has(name) || /^aria-[a-z-]+$/.test(name);
}

/** The elements that are not copied, with their children: they run, load or style something */
export const NOT_COPIED_TAGS: ReadonlySet<string> = new Set([
  'script',
  'style',
  'link',
  'meta',
  'base',
  'noscript',
  'template',
  'head',
  'title',
  'source',
  'track',
  'param',
]);

/** The elements that load another document or media: their place is kept as an empty box */
export const KEPT_AS_BOX_TAGS: ReadonlySet<string> = new Set([
  'iframe',
  'frame',
  'object',
  'embed',
  'video',
  'audio',
  'portal',
  'fencedframe',
]);

// ---- Pseudo-elements -----------------------------------------------------------------------------

export type PseudoContent =
  /** There is no box */
  | { kind: 'none' }
  /** There is one and it says this text (which can be empty) */
  | { kind: 'text'; text: string }
  /** There is one, and what it says is an attribute, a counter, an image, a quote: not copied as text */
  | { kind: 'other' };

/**
 * What a computed `content` says. The browser writes strings in double quotes with `\` escapes;
 * several strings in a row are one text. Anything else is `other`
 */
export function pseudoContent(content: string): PseudoContent {
  const value = content.trim();
  if (value === '' || value === 'none' || value === 'normal') return { kind: 'none' };
  let text = '';
  let index = 0;
  while (index < value.length) {
    if (/\s/.test(value[index])) {
      index++;
      continue;
    }
    if (value[index] !== '"') return { kind: 'other' };
    index++;
    for (;;) {
      if (index >= value.length) return { kind: 'other' };
      const char = value[index];
      if (char === '"') {
        index++;
        break;
      }
      if (char !== '\\') {
        text += char;
        index++;
        continue;
      }
      index++;
      const hex = /^[0-9a-f]{1,6}/i.exec(value.slice(index));
      if (hex) {
        const code = Number.parseInt(hex[0], 16);
        text +=
          code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
            ? String.fromCodePoint(code)
            : '\ufffd';
        index += hex[0].length;
        if (/\s/.test(value[index] ?? '')) index++;
      } else if (value[index] === '\n') {
        index++;
      } else if (index < value.length) {
        text += value[index];
        index++;
      }
    }
  }
  return { kind: 'text', text };
}

// ---- The size of a PNG ---------------------------------------------------------------------------

export interface PngSize {
  /** The pixels of the image */
  width: number;
  height: number;
  /** How many pixels there are for one px of the page */
  scale: 1 | 2;
}

/** The pixels a PNG of a snapshot has: twice the px when that fits, one for one when it fits, or why not */
export function pngSize(width: number, height: number): PngSize | { error: string } {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    return { error: 'The page has no size to draw' };
  }
  if (width > MAX_SNAPSHOT_SIDE || height > MAX_SNAPSHOT_SIDE) {
    return { error: `The page is too large for a PNG (over ${MAX_SNAPSHOT_SIDE} px on a side)` };
  }
  if (
    width * height * 4 <= MAX_SNAPSHOT_PIXELS &&
    width * 2 <= MAX_SNAPSHOT_SIDE &&
    height * 2 <= MAX_SNAPSHOT_SIDE
  ) {
    return { width: width * 2, height: height * 2, scale: 2 };
  }
  if (width * height <= MAX_SNAPSHOT_PIXELS) return { width, height, scale: 1 };
  return { error: `The page is too large for a PNG (over ${MAX_SNAPSHOT_PIXELS} pixels)` };
}

/** What a PNG leaves out or draws plainly, whatever the page has: said under every PNG */
export const PNG_NOTE =
  'A PNG leaves out images and web fonts that are not in the page itself, and draws form controls plainly';

/**
 * The source of an image that draws the markup (a well-formed XHTML element) at `size`: an SVG
 * with the markup in a `foreignObject`, as a data URL. An image that is an SVG runs no script and
 * loads nothing, so what the markup names is not fetched
 */
export function svgImageSource(
  xhtml: string,
  width: number,
  height: number,
  size: PngSize,
): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size.width}" height="${size.height}" ` +
    `viewBox="0 0 ${width} ${height}"><foreignObject x="0" y="0" width="${width}" height="${height}">` +
    `${xhtml}</foreignObject></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

// ---- Notes ---------------------------------------------------------------------------------------

/** What the snapshot left out or kept as it was, counted while it was read */
export interface SnapshotCounts {
  /** Tag name -> how many of that element were left as an empty box */
  boxes: Record<string, number>;
  /** Canvases that were not copied (too big, or the browser refused to give their pixels) */
  canvases: number;
  /** Elements that were scrolled (they are copied from the top) */
  scrolled: number;
  /** Families of web fonts the page loaded that the snapshot uses by name */
  fonts: string[];
  /** Addresses of images that are kept as addresses (http, https) */
  addresses: number;
  /** Values and attributes that had an address that is not kept (`javascript:`, `blob:`, ...) */
  unsafe: number;
  /** Pseudo-elements whose content is not a string (an attribute, a counter, an image) */
  pseudoOther: number;
  /** `use` elements that point at something that is not in the snapshot */
  missingUse: number;
  /** Properties that the browser does not know (it answered nothing for them on any element) */
  unknownProperties: string[];
}

export const emptyCounts = (): SnapshotCounts => ({
  boxes: {},
  canvases: 0,
  scrolled: 0,
  fonts: [],
  addresses: 0,
  unsafe: 0,
  pseudoOther: 0,
  missingUse: 0,
  unknownProperties: [],
});

/** The notes of a snapshot, in a fixed order, each of at most `MAX_SNAPSHOT_NOTE_CHARS` */
export function snapshotNotes(counts: SnapshotCounts): string[] {
  const notes: string[] = [];
  const boxes = Object.entries(counts.boxes).sort(([a], [b]) => (a < b ? -1 : 1));
  if (boxes.length > 0) {
    notes.push(
      `Left as empty boxes of their size: ${boxes.map(([tag, n]) => `${n} <${tag}>`).join(', ')}`,
    );
  }
  if (counts.canvases > 0) {
    notes.push(
      `Canvases not copied (too large, or the browser would not give the pixels): ${counts.canvases}`,
    );
  }
  if (counts.scrolled > 0) {
    notes.push(`Scrolled containers are copied from the top: ${counts.scrolled}`);
  }
  if (counts.fonts.length > 0) {
    const names = counts.fonts.slice(0, 6).join(', ') + (counts.fonts.length > 6 ? ', ...' : '');
    notes.push(`Web fonts are used by name, not included: ${names}`);
  }
  if (counts.addresses > 0) {
    notes.push(
      `Images and backgrounds kept as an address, not included (a PNG leaves them out): ${counts.addresses}`,
    );
  }
  if (counts.unsafe > 0) {
    notes.push(
      `Values left out for an address that is not http, https or an image in the page itself: ${counts.unsafe}`,
    );
  }
  if (counts.pseudoOther > 0) {
    notes.push(
      `Generated content that is not a string (an attribute, a counter, an image) is not copied: ${counts.pseudoOther}`,
    );
  }
  if (counts.missingUse > 0) {
    notes.push(`SVG references that point outside the copy: ${counts.missingUse}`);
  }
  if (counts.unknownProperties.length > 0) {
    notes.push(
      `Properties this browser does not know: ${counts.unknownProperties.slice(0, 6).join(', ')}`,
    );
  }
  return notes.slice(0, MAX_SNAPSHOT_NOTES).map((note) => note.slice(0, MAX_SNAPSHOT_NOTE_CHARS));
}

// ---- The answer ----------------------------------------------------------------------------------

export interface Snapshot {
  html: string;
  /** The size of the page's box, in px (it is the size of a PNG, before the scale) */
  width: number;
  height: number;
  notes: string[];
}

/**
 * The answer of the preview, checked. The preview is a page of the user's project that can say
 * anything on the channel, so what comes back is text to be shown and nothing else: it is checked
 * here, as `requestHtml` does for the plain markup
 */
export function parseSnapshot(message: unknown): Snapshot {
  const answer = message as {
    ok?: unknown;
    html?: unknown;
    width?: unknown;
    height?: unknown;
    notes?: unknown;
    error?: unknown;
  } | null;
  if (answer?.ok === false && typeof answer.error === 'string') {
    throw new Error(answer.error.slice(0, 200));
  }
  if (
    answer?.ok !== true ||
    typeof answer.html !== 'string' ||
    answer.html.length > MAX_SNAPSHOT_HTML ||
    typeof answer.width !== 'number' ||
    typeof answer.height !== 'number' ||
    !Number.isInteger(answer.width) ||
    !Number.isInteger(answer.height) ||
    answer.width < 1 ||
    answer.height < 1 ||
    answer.width > 1_000_000 ||
    answer.height > 1_000_000 ||
    !Array.isArray(answer.notes)
  ) {
    throw new Error('The answer could not be read');
  }
  const notes = answer.notes
    .filter((note): note is string => typeof note === 'string')
    .slice(0, MAX_SNAPSHOT_NOTES)
    .map((note) => note.slice(0, MAX_SNAPSHOT_NOTE_CHARS));
  return { html: answer.html, width: answer.width, height: answer.height, notes };
}
