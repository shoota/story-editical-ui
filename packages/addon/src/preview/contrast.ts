import { isBesideRoot } from './portals.ts';
import {
  composite,
  type ContrastReport,
  type ContrastRow,
  contrastRatio,
  colorDistance,
  isLargeText,
  type Level,
  MAX_CANDIDATES,
  MAX_FAILING,
  MAX_SCANNED,
  MAX_SUGGESTIONS,
  MAX_UNKNOWN_ROWS,
  passes,
  requiredRatio,
  type Rgba,
  toHex,
  type TokenSuggestion,
  UNKNOWN_REASONS,
  type UnknownReason,
  type UnknownRow,
} from '../shared/contrast.ts';
import { showsOwnCanvas, usedScheme } from '../shared/color-scheme.ts';
import { isTokenName } from '../shared/tokens.ts';
import type { Mount } from './apply.ts';
import { targetFor } from './describe.ts';
import { UI_ATTR } from './overlay.ts';

// The contrast of the texts of a story (feature `contrast`), from what the browser computed.
//
// A text is given a ratio only when both of its colors are fully known. Anything the browser can
// paint behind or over it that is not a plain color (an image, a gradient, an opacity, a filter, a
// blend mode, something on top of it) makes the answer "cannot tell", and says why.

/** Text nodes walked in one scan, whether they hold a text or not */
const MAX_VISITED = 100_000;
const SKIP_TAGS = new Set(['script', 'style', 'noscript', 'template', 'head', 'title']);
/** The scan gives up after this long, and says so */
const TIME_BUDGET_MS = 1500;
/** Failing texts that are given token suggestions (each one tries every token) */
const MAX_SUGGESTED = 30;
const CSS_WIDE = /^(?:currentcolor|inherit|initial|unset|revert|revert-layer)$/i;
const RGB =
  /^rgba?\(\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*(?:[,/]\s*([\d.]+)(%?)\s*)?\)$/i;

/**
 * Turns a color the browser understands into channels, whatever the syntax: what a computed style
 * says for a plain color is read as it is, and anything else (`color(srgb …)`, `oklch()`, a
 * `color-mix()` that was kept) is painted on a pixel and read back, so that no CSS color parser is
 * written here. A color it cannot read is undefined
 */
export function createColorReader() {
  const cache = new Map<string, Rgba | undefined>();
  let context: CanvasRenderingContext2D | null | undefined;

  /** A browser that hides or noises the pixels of a canvas (fingerprint protection) gives wrong colors with no sign of it */
  const trusted = (canvas: CanvasRenderingContext2D) => {
    canvas.fillStyle = 'rgb(12, 34, 56)';
    canvas.clearRect(0, 0, 1, 1);
    canvas.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data;
    return r === 12 && g === 34 && b === 56 && a === 255;
  };

  const viaCanvas = (value: string): Rgba | undefined => {
    if (context === undefined) {
      const made = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      context = made && trusted(made) ? made : null;
    }
    if (!context) return undefined;
    const set = (sentinel: string) => {
      context!.fillStyle = sentinel;
      context!.fillStyle = value;
      return context!.fillStyle;
    };
    // An invalid color leaves the sentinel as it was; two different ones tell it from a valid color
    // that happens to be the sentinel
    if (set('#010203') === '#010203' && set('#040506') === '#040506') return undefined;
    context.clearRect(0, 0, 1, 1);
    context.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
    return { r: r!, g: g!, b: b!, a: a! / 255 };
  };

  const read = (raw: string): Rgba | undefined => {
    const value = raw.trim();
    if (!value || value.length > 300 || CSS_WIDE.test(value)) return undefined;
    if (cache.has(value)) return cache.get(value);
    let color: Rgba | undefined;
    const match = RGB.exec(value);
    if (match) {
      const alpha = match[4] === undefined ? 1 : Number(match[4]) / (match[5] ? 100 : 1);
      // A value from a custom property is text as it was written: `rgb(300 0 0)` means 255
      const channel = (text: string | undefined) => Math.min(255, Math.max(0, Number(text)));
      color = {
        r: channel(match[1]),
        g: channel(match[2]),
        b: channel(match[3]),
        a: Math.min(1, Math.max(0, alpha)),
      };
      if (![color.r, color.g, color.b, color.a].every(Number.isFinite)) color = undefined;
    } else {
      try {
        color = viaCanvas(value);
      } catch {
        color = undefined;
      }
    }
    if (cache.size < 5000) cache.set(value, color);
    return color;
  };
  return read;
}

/**
 * What the screen shows under everything that has no background of its own. That is the page's
 * canvas (`Canvas` follows the page's `color-scheme`), unless the page is in an iframe whose element
 * has the same color scheme: then the browser leaves the canvas transparent and what shows is the
 * iframe element's own background (Storybook's manager gives it a white one, so a dark page in a
 * dark manager is white on the screen while `Canvas` is dark). The probe goes in the editor's own
 * container, so that the story's DOM is not touched and the observer that re-applies edits does not
 * wake up
 */
function canvasColor(read: ReturnType<typeof createColorReader>, host: Element): Rgba {
  const probe = document.createElement('div');
  probe.setAttribute(UI_ATTR, '');
  probe.style.cssText = 'position:absolute;width:0;height:0;background-color:Canvas;';
  host.append(probe);
  try {
    const color = read(getComputedStyle(probe).backgroundColor);
    const own = color && color.a === 1 ? color : { r: 255, g: 255, b: 255, a: 1 };
    return behindFrame(read, own) ?? own;
  } finally {
    probe.remove();
  }
}

/**
 * What shows through a transparent canvas: the layers behind the iframe element, up the manager's
 * tree to the first opaque one, or the canvas itself when there is none. Nothing when the page is
 * not in a frame that can be read (another origin), or when the browser paints the canvas
 */
function behindFrame(read: ReturnType<typeof createColorReader>, canvas: Rgba): Rgba | undefined {
  try {
    const frame = window.frameElement;
    if (!frame) return undefined;
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const view = frame.ownerDocument.defaultView ?? window;
    const page = usedScheme(getComputedStyle(document.documentElement).colorScheme, prefersDark);
    const holder = usedScheme(view.getComputedStyle(frame).colorScheme, prefersDark);
    if (showsOwnCanvas(page, holder)) return undefined;
    const layers: Rgba[] = [];
    let shown = canvas;
    for (let el: Element | null = frame; el; el = el.parentElement) {
      const color = read(view.getComputedStyle(el).backgroundColor);
      if (!color || color.a === 0) continue;
      if (color.a === 1) {
        shown = color;
        break;
      }
      layers.push(color);
    }
    for (let i = layers.length - 1; i >= 0; i--) shown = composite(layers[i]!, shown);
    return shown;
  } catch {
    return undefined;
  }
}

interface NodeLook {
  opacity: boolean;
  blendOrFilter: boolean;
  textClip: boolean;
  image: boolean;
  background: Rgba | undefined;
  /** The element is the host of a shadow tree, or is slotted into one */
  shadow: boolean;
}

/** Boxes of their own that paint something wherever they are */
const PAINTERS = new Set(['img', 'video', 'canvas', 'picture', 'iframe', 'object', 'embed', 'svg']);

export interface ScanOptions {
  level: Level;
  /** Where the probe for the page's canvas color is put (the editor's own overlay container) */
  host: Element;
  /** The color tokens that may be suggested */
  tokens: readonly string[];
}

export interface ScanResult {
  report: ContrastReport;
  /** The elements of the texts that fail, to be outlined */
  flagged: Element[];
}

export function scanContrast(storyId: string, mount: Mount, options: ScanOptions): ScanResult {
  const started = performance.now();
  const late = () => performance.now() - started > TIME_BUDGET_MS;
  const read = createColorReader();
  const base = canvasColor(read, options.host);
  const tokens = options.tokens.filter(isTokenName).slice(0, MAX_CANDIDATES);

  const looks = new Map<Element, NodeLook>();
  const lookOf = (node: Element): NodeLook => {
    let look = looks.get(node);
    if (look) return look;
    const style = getComputedStyle(node);
    // `display: contents` has no box: what it says about a background or an opacity paints nothing
    look =
      style.display === 'contents'
        ? {
            opacity: false,
            blendOrFilter: false,
            textClip: false,
            image: false,
            background: { r: 0, g: 0, b: 0, a: 0 },
            shadow: Boolean(node.shadowRoot || node.assignedSlot),
          }
        : {
            opacity: Number.parseFloat(style.opacity) < 1,
            blendOrFilter:
              style.mixBlendMode !== 'normal' ||
              style.filter !== 'none' ||
              style.backdropFilter !== 'none',
            textClip: /text/.test(style.backgroundClip),
            image: style.backgroundImage !== 'none',
            background: read(style.backgroundColor),
            shadow: Boolean(node.shadowRoot || node.assignedSlot),
          };
    looks.set(node, look);
    return look;
  };

  /** A pseudo-element laid over the element (a scrim, a veil): its pixels are not in anyone's computed background */
  const veils = new Map<Element, boolean>();
  const veilOf = (node: Element): boolean => {
    let found = veils.get(node);
    if (found === undefined) {
      found = hasVeil(node);
      veils.set(node, found);
    }
    return found;
  };
  const hasVeil = (node: Element): boolean => {
    for (const which of ['::before', '::after']) {
      const style = getComputedStyle(node, which);
      if (style.content === 'none' || style.content === 'normal' || style.display === 'none')
        continue;
      if (style.position !== 'absolute' && style.position !== 'fixed') continue;
      if (style.backgroundImage === 'none' && !((read(style.backgroundColor)?.a ?? 0) > 0))
        continue;
      // A stripe or an underline is a decoration, a box that is as large as the element covers it
      const box = node.getBoundingClientRect();
      const width = Number.parseFloat(style.width);
      const height = Number.parseFloat(style.height);
      if (width < box.width / 2 || height < box.height / 2) continue;
      return true;
    }
    return false;
  };

  /** Whether a text is under a disabled control: WCAG asks nothing of what is not available */
  const inactive = (element: Element) => {
    for (let node: Element | null = element; node; node = node.parentElement) {
      if (
        node.matches(
          'button:disabled, input:disabled, select:disabled, textarea:disabled, optgroup:disabled, option:disabled, [aria-disabled="true"]',
        )
      ) {
        return true;
      }
      if (node instanceof HTMLLabelElement && node.control?.matches(':disabled')) return true;
      if (node === mount.root) break;
    }
    return false;
  };

  /** Painted at one point: boxes that are not the text's own chain, over it or under it */
  const paints = (el: Element) => {
    const look = lookOf(el);
    return (
      look.image ||
      (look.background?.a ?? 0) > 0 ||
      PAINTERS.has(el.localName) ||
      el.closest('svg') !== null
    );
  };
  /**
   * `opaque` is the layer of the text's own chain that is opaque there, when there is one: what is
   * behind it (a scrim under a dialog's panel, the page under a card) is hidden by it and is not
   * looked at
   */
  const overlapAt = (element: Element, x: number, y: number, opaque?: Element) => {
    const all = document.elementsFromPoint(x, y).filter((el) => !el.closest(`[${UI_ATTR}]`));
    const floor = opaque ? all.indexOf(opaque) : -1;
    const stack = floor === -1 ? all : all.slice(0, floor + 1);
    const own = stack.findIndex((el) => element.contains(el));
    // The text's own box does not take the point (`pointer-events: none`, or covered by a box
    // that does): where it sits in the stack is not known
    if (own === -1) return true;
    return stack.some((el, i) => {
      if (element.contains(el)) return false;
      // An ancestor above the text paints over it (a scrim, a negative `z-index`); one below is what it sits on
      return el.contains(element) ? i < own : paints(el);
    });
  };

  /** The center of the text lies in a box of the layer (a text that hangs out of its parent is not on its color) */
  const under = (layer: Element, x: number, y: number) =>
    layer === document.documentElement ||
    layer === document.body ||
    [...layer.getClientRects()].some(
      (box) => x >= box.left - 1 && x <= box.right + 1 && y >= box.top - 1 && y <= box.bottom + 1,
    );

  // The texts: each element that holds some of its own, once
  const texts: { element: Element; node: Text }[] = [];
  const seen = new Set<Element>();
  let truncated = false;
  // The story's root, and what a portal drew beside it on the body (a dialog, a popover, a tooltip)
  const tops: Element[] = [];
  for (const child of document.body.children) {
    if (child.contains(mount.root)) tops.push(mount.root);
    else if (isBesideRoot(child, mount.root)) tops.push(child);
  }
  if (tops.length === 0) tops.push(mount.root);
  let visited = 0;
  scan: for (const top of tops) {
    const walker = document.createTreeWalker(top, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      // A page of many nodes with no text in them is walked within the same limits as one with much
      if (++visited > MAX_VISITED || (visited % 500 === 0 && late())) {
        truncated = true;
        break scan;
      }
      const parent = node.parentElement;
      if (!parent || seen.has(parent) || !node.nodeValue || !/\S/.test(node.nodeValue)) continue;
      if (SKIP_TAGS.has(parent.localName)) continue;
      seen.add(parent);
      if (texts.length >= MAX_SCANNED) {
        truncated = true;
        break scan;
      }
      texts.push({ element: parent, node: node as Text });
    }
  }

  let passing = 0;
  let exempt = 0;
  let scanned = 0;
  /** Judged against the browser's canvas color, because no element behind the text paints a background */
  let onCanvas = 0;
  /** Judged without the check for something painted over or under it, because it is not on the screen */
  let offscreen = 0;
  const failing: ContrastRow[] = [];
  const failingElements: Element[] = [];
  let failingCount = 0;
  const unknown: UnknownRow[] = [];
  const counts = new Map<UnknownReason, number>();
  const unknownRow = (element: Element, reason: UnknownReason) => {
    counts.set(reason, (counts.get(reason) ?? 0) + 1);
    if (unknown.length < MAX_UNKNOWN_ROWS)
      unknown.push({ target: targetFor(element, mount), reason });
  };

  for (const { element, node } of texts) {
    if (late()) {
      truncated = true;
      break;
    }
    const style = getComputedStyle(element);
    if (style.visibility !== 'visible') continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const rect = [...range.getClientRects()].find((item) => item.width > 0 && item.height > 0);
    if (!rect) continue;
    // Text that is there for screen readers only (a 1px box that clips) is not a text to read
    const box = element.getBoundingClientRect();
    if (
      (box.width <= 1 || box.height <= 1) &&
      (style.overflow !== 'visible' || style.clip !== 'auto' || style.clipPath !== 'none')
    ) {
      continue;
    }
    scanned++;
    if (inactive(element)) {
      exempt++;
      continue;
    }
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;

    let reason: UnknownReason | undefined;
    if (element.closest('svg')) reason = 'svg';
    // `-webkit-text-fill-color` paints the text when it is set, whatever `color` says
    if (style.webkitTextFillColor !== style.color) reason ??= 'text-fill';
    const foreground = read(style.color);
    if (!foreground) reason ??= 'color';

    // From the text up: what is behind it, layer by layer, until one is opaque
    const layers: { color: Rgba; element: Element }[] = [];
    let settled = false;
    for (let ancestor: Element | null = element; ancestor; ancestor = ancestor.parentElement) {
      const look = lookOf(ancestor);
      if (look.opacity) reason ??= 'opacity';
      if (look.blendOrFilter) reason ??= 'blend-or-filter';
      if (look.textClip) reason ??= 'text-clip';
      // Text that a shadow tree draws or that is slotted into one: its styles are not the ones read here
      if (look.shadow) reason ??= 'shadow';
      // A veil lies over everything under its element, so it counts above the opaque layer too
      if (veilOf(ancestor)) reason ??= 'covered';
      if (settled) continue;
      if (look.image) reason ??= 'background-image';
      if (!look.background) reason ??= 'color';
      else if (look.background.a > 0) {
        if (!under(ancestor, x, y)) reason ??= 'outside';
        layers.push({ color: look.background, element: ancestor });
        if (look.background.a >= 1) settled = true;
      }
    }

    // Something painted over or under the text that is not part of its chain (a positioned box, a
    // sticky bar, a picture behind it). Only for text that is on the screen: `elementsFromPoint`
    // does not see the rest, which is counted
    const onScreen = rect.left >= 0 && rect.top >= 0 && x < innerWidth && y < innerHeight;
    if (
      !reason &&
      onScreen &&
      overlapAt(element, x, y, settled ? layers[layers.length - 1]!.element : undefined)
    ) {
      reason = 'covered';
    }

    if (reason || !foreground) {
      unknownRow(element, reason ?? 'color');
      continue;
    }

    // Laid up from what is opaque (or the page's canvas) to the layer nearest the text
    const above = settled ? layers.slice(0, -1) : layers;
    let background: Rgba = settled ? layers[layers.length - 1]!.color : base;
    for (let i = above.length - 1; i >= 0; i--) background = composite(above[i]!.color, background);
    const effective = composite(foreground, background);
    if (!settled) onCanvas++;
    if (!onScreen) offscreen++;

    const size = Number.parseFloat(style.fontSize);
    const weight = Number.parseInt(style.fontWeight, 10) || 400;
    const large = isLargeText(size, weight);
    const required = requiredRatio(options.level, large);
    const ratio = contrastRatio(effective, background);
    if (passes(ratio, required)) {
      passing++;
      continue;
    }
    failingCount++;
    // Beyond the limit a failing text is counted and not listed
    if (failing.length >= MAX_FAILING) continue;
    const row: ContrastRow = {
      target: targetFor(element, mount),
      text: (node.nodeValue ?? '').trim().replace(/\s+/g, ' ').slice(0, 60),
      fg: toHex(effective),
      bg: toHex(background),
      ratio,
      required,
      large,
      size,
      weight,
      suggestions: [],
    };
    // The one layer that paints the background, when the story owns it, can be given a token
    const layer = layers.length === 1 && settled ? layers[0]!.element : undefined;
    if (layer && layer !== mount.root && mount.root.contains(layer)) {
      row.bgTarget = targetFor(layer, mount);
    }
    if (failing.length < MAX_SUGGESTED && tokens.length > 0 && !late()) {
      row.suggestions = suggest({
        read,
        tokens,
        element,
        layer: row.bgTarget ? layer : undefined,
        foreground,
        effective,
        background,
        required,
      });
    }
    failing.push(row);
    failingElements.push(element);
  }

  const byReason = [...counts]
    .map(([reason, count]) => ({ reason, count }))
    .sort(
      (a, b) =>
        b.count - a.count || UNKNOWN_REASONS.indexOf(a.reason) - UNKNOWN_REASONS.indexOf(b.reason),
    );
  return {
    report: {
      storyId,
      level: options.level,
      scanned,
      passing,
      exempt,
      onCanvas,
      offscreen,
      failing,
      failingCount,
      unknownCount: [...counts.values()].reduce((sum, n) => sum + n, 0),
      unknownByReason: byReason,
      unknown,
      truncated,
    },
    flagged: failingElements,
  };
}

/**
 * Tokens that would pass: for the text, and (when one element paints the background) for the
 * background, each held against the other color as it is. What a token comes to is read where the
 * text is, because that is where its value is decided (a theme sets it on a wrapper). The nearest
 * colors first, one per color
 */
function suggest(input: {
  read: ReturnType<typeof createColorReader>;
  tokens: readonly string[];
  element: Element;
  layer: Element | undefined;
  foreground: Rgba;
  effective: Rgba;
  background: Rgba;
  required: number;
}): TokenSuggestion[] {
  const { read, tokens, element, layer, foreground, effective, background, required } = input;
  const best = (
    side: TokenSuggestion['side'],
    where: Element,
    pass: (color: Rgba) => { color: Rgba; ratio: number } | undefined,
    from: Rgba,
  ) => {
    const style = getComputedStyle(where);
    const found: { name: string; color: string; ratio: number; distance: number }[] = [];
    for (const name of tokens) {
      const raw = style.getPropertyValue(name);
      // A value that depends on the element it is used on (`light-dark()` follows its color-scheme,
      // `currentcolor` its color) cannot be read from a canvas that is not there
      if (/light-dark\(|currentcolor/i.test(raw)) continue;
      const color = read(raw);
      if (!color) continue;
      const result = pass(color);
      if (result) {
        found.push({
          name,
          color: toHex(result.color),
          ratio: result.ratio,
          distance: colorDistance(result.color, from),
        });
      }
    }
    found.sort((a, b) => a.distance - b.distance || (a.name < b.name ? -1 : 1));
    const seen = new Set<string>();
    const out: TokenSuggestion[] = [];
    for (const item of found) {
      if (seen.has(item.color)) continue;
      seen.add(item.color);
      out.push({ side, name: item.name, color: item.color, ratio: item.ratio });
      if (out.length >= MAX_SUGGESTIONS) break;
    }
    return out;
  };
  const text = best(
    'text',
    element,
    (color) => {
      const shown = composite(color, background);
      const ratio = contrastRatio(shown, background);
      return passes(ratio, required) ? { color: shown, ratio } : undefined;
    },
    effective,
  );
  const behind = layer
    ? best(
        'background',
        layer,
        (color) => {
          // Only a color that covers what is under it: a translucent one would be something else
          if (color.a < 1) return undefined;
          const shown = composite(foreground, color);
          const ratio = contrastRatio(shown, color);
          return passes(ratio, required) ? { color, ratio } : undefined;
        },
        background,
      )
    : [];
  return [...text, ...behind];
}

/**
 * Calls `onStale` once, the first time the page changes after a check: the markup, an attribute,
 * a text, a style sheet's text. A change in the editor's own UI, or one of its `data-se-*`
 * attributes, is not the page changing. Returns what stops the watching
 */
export function watchStale(onStale: () => void) {
  const own = (node: Node): boolean =>
    node instanceof Element
      ? node.closest(`[${UI_ATTR}]`) !== null
      : own(node.parentNode ?? document.documentElement);
  const observer = new MutationObserver((records) => {
    const changed = records.some((record) => {
      if (record.type === 'attributes' && record.attributeName?.startsWith('data-se-'))
        return false;
      if (own(record.target)) return false;
      if (record.type === 'childList') {
        const nodes = [...record.addedNodes, ...record.removedNodes];
        if (
          nodes.length > 0 &&
          nodes.every((node) => node instanceof Element && node.hasAttribute(UI_ATTR))
        ) {
          return false;
        }
      }
      return true;
    });
    if (changed) stale();
  });
  observer.observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  // What changes the page without a change of the DOM: the window's size (a media query), the
  // user's color scheme, and a layout that moves (an image or a font that arrived)
  const stale = () => {
    stop();
    onStale();
  };
  const scheme = matchMedia('(prefers-color-scheme: dark)');
  window.addEventListener('resize', stale);
  scheme.addEventListener('change', stale);
  let first = true;
  const layout = new ResizeObserver(() => {
    // It reports once as soon as it starts looking
    if (first) first = false;
    else stale();
  });
  layout.observe(document.body);
  function stop() {
    observer.disconnect();
    layout.disconnect();
    window.removeEventListener('resize', stale);
    scheme.removeEventListener('change', stale);
  }
  return stop;
}
