import {
  cleanCssValue,
  emptyCounts,
  KEPT_AS_BOX_TAGS,
  keepAttribute,
  MAX_CANVAS_URL,
  MAX_SNAPSHOT_ELEMENTS,
  MAX_SNAPSHOT_HTML,
  NOT_COPIED_TAGS,
  pseudoContent,
  SNAPSHOT_AS_STYLED,
  SNAPSHOT_BUDGET_MS,
  SNAPSHOT_CURRENT_COLOR,
  SNAPSHOT_PROPERTIES,
  type Snapshot,
  type SnapshotCounts,
  safeUrl,
  snapshotNotes,
} from '../shared/snapshot.ts';

// The markup of what a story draws now with the style it is drawn with written on each element
// (feature `htmlSnapshot`), so that it looks the same with none of the page's stylesheets.
//
// It is built from nothing, element by element, in a document that has no browsing context (what
// is not copied cannot run, load or style anything there); a node of the page is never moved or
// changed. For each element the computed style is read and only what is not the same as it would
// be anyway is written: the value of the same tag in a blank page, or, for what a child takes from
// its parent, the parent's. The sizes are read as the style has them (`width: auto` stays `auto`),
// so the copy is laid out again by whatever it is put in. What a copy cannot hold is counted and
// said in the notes.

type Values = Record<string, string>;

const HTML_NS = 'http://www.w3.org/1999/xhtml';
const SVG_NS = 'http://www.w3.org/2000/svg';
const MAX_DEPTH = 200;
/** Elements with no content: nothing is put in them */
const VOID = new Set(['img', 'input', 'br', 'hr', 'wbr', 'area', 'col', 'embed', 'meta', 'source']);

class Stop extends Error {}

interface State {
  doc: Document;
  base: string;
  counts: SnapshotCounts;
  started: number;
  count: number;
  ids: Set<string>;
  uses: string[];
  families: Set<string>;
  /** Properties the browser answered something for, at least once */
  known: Set<string>;
  defaults: Map<string, Values>;
  /** What an element that sets nothing has in the blank page: what inheriting gives */
  inheriting: Values;
  probe: { win: Window; doc: Document };
}

/** `computedStyleMap()` of an element, when the browser has it */
const styleMapOf = (el: Element) =>
  typeof el.computedStyleMap === 'function' ? el.computedStyleMap() : undefined;

function readValues(
  cs: CSSStyleDeclaration,
  map: StylePropertyMapReadOnly | undefined,
  known?: Set<string>,
): Values {
  const values: Values = Object.create(null);
  for (const { name } of SNAPSHOT_PROPERTIES) {
    let value = '';
    if (map && SNAPSHOT_AS_STYLED.has(name)) {
      try {
        value = map
          .getAll(name)
          .map((part) => String(part))
          .join(', ');
      } catch {
        value = '';
      }
    }
    if (value === '') value = cs.getPropertyValue(name).trim();
    values[name] = value;
    if (value !== '') known?.add(name);
  }
  return values;
}

/** What the same tag is in a blank page: what an element needs no style for */
function defaultsOf(s: State, namespace: string | null, tag: string): Values {
  const key = `${namespace} ${tag}`;
  const kept = s.defaults.get(key);
  if (kept) return kept;
  const element = s.probe.doc.createElementNS(namespace, tag);
  s.probe.doc.body.append(element);
  const values = readValues(s.probe.win.getComputedStyle(element), styleMapOf(element));
  element.remove();
  s.defaults.set(key, values);
  return values;
}

const clip = (text: string, length: number) =>
  text.length > length ? text.slice(0, length) : text;

/** The declarations that an element needs: what is not what the same tag or its parent has */
function declarations(
  s: State,
  values: Values,
  defaults: Values,
  parent: Values | undefined,
  root: boolean,
): string {
  let text = '';
  for (const { name, inherited } of SNAPSHOT_PROPERTIES) {
    const value = values[name];
    if (!value) continue;
    // The root is written with all that is inherited, so that it does not take it from where it is put
    // What the element has if the copy says nothing: the parent's, for what is inherited, unless
    // the tag's own rules in the browser set it (a field's font, a link's color, a heading's size:
    // those are not taken from the parent); the tag's, for the rest; and for what is `currentcolor`
    // unless the page says another (the tag's rules have it as the color: a field's border has its
    // own), the element's own color
    const reference = inherited
      ? root
        ? undefined
        : defaults[name] !== s.inheriting[name]
          ? defaults[name]
          : parent?.[name]
      : SNAPSHOT_CURRENT_COLOR.has(name) && defaults[name] === defaults.color
        ? values.color
        : defaults[name];
    if (value === reference) continue;
    const cleaned = cleanCssValue(value, s.base);
    if (cleaned.value === undefined) {
      s.counts.unsafe++;
      continue;
    }
    s.counts.addresses += cleaned.external;
    if (name === 'font-family') {
      for (const family of cleaned.value.split(',')) {
        s.families.add(
          family
            .trim()
            .replace(/^["']|["']$/g, '')
            .toLowerCase(),
        );
      }
    }
    text += `${name}:${cleaned.value};`;
  }
  return text;
}

function addressOf(el: Element, name: string, kind: 'link' | 'image', s: State) {
  const raw = el.getAttribute(name);
  if (raw === null) return undefined;
  const kept = safeUrl(raw, kind, s.base);
  if (kept === undefined) {
    s.counts.unsafe++;
    return undefined;
  }
  if (/^https?:/i.test(kept) && kind === 'image') s.counts.addresses++;
  return kept;
}

function copyAttributes(el: Element, copy: Element, s: State, svg: boolean, root: boolean) {
  const tag = el.localName;
  for (const name of el.getAttributeNames()) {
    if (name.startsWith('data-se-')) continue;
    // Where the copy is put has its own ids
    if (root && name === 'id') continue;
    // Set below from what the control holds now, not from what it was written with
    if (tag === 'input' && (name === 'value' || name === 'checked')) continue;
    if (name === 'href' || name === 'xlink:href') {
      if (tag === 'a' || tag === 'area') {
        const kept = addressOf(el, name, 'link', s);
        if (kept !== undefined) copy.setAttribute('href', kept);
      } else if (svg && (tag === 'use' || tag === 'image')) {
        const kept = addressOf(el, name, 'image', s);
        if (kept !== undefined) {
          copy.setAttribute('href', kept);
          if (tag === 'use' && kept.startsWith('#')) s.uses.push(kept.slice(1));
        }
      }
      continue;
    }
    if (name === 'src') {
      if (tag === 'img') {
        // What the page shows, of the images the browser could choose from
        const shown = (el as HTMLImageElement).currentSrc;
        const kept = safeUrl(shown || el.getAttribute('src') || '', 'image', s.base);
        if (kept === undefined) s.counts.unsafe++;
        else {
          if (/^https?:/i.test(kept)) s.counts.addresses++;
          copy.setAttribute('src', kept);
        }
      }
      continue;
    }
    if (!keepAttribute(name, svg)) continue;
    let value = el.getAttribute(name) ?? '';
    if (svg && /url\(/i.test(value)) {
      const cleaned = cleanCssValue(value, s.base);
      if (cleaned.value === undefined) {
        s.counts.unsafe++;
        continue;
      }
      value = cleaned.value;
    }
    copy.setAttribute(name, clip(value, 4_000));
  }
}

/** What a control holds now, written the way markup says it */
function copyControlState(el: Element, copy: Element) {
  if (el instanceof HTMLInputElement) {
    if (el.type === 'checkbox' || el.type === 'radio') {
      if (el.checked) copy.setAttribute('checked', '');
    } else if (el.type !== 'password' && el.type !== 'file' && el.value) {
      // A password is not something to leave in a copy
      copy.setAttribute('value', clip(el.value, 10_000));
    }
  } else if (el instanceof HTMLOptionElement) {
    if (el.selected) copy.setAttribute('selected', '');
  }
}

function copyNode(s: State, node: Node, into: Element, parent: Values, depth: number) {
  if (node.nodeType === Node.TEXT_NODE) {
    let text = (node as Text).data;
    // A parser leaves out the line break right after the opening tag of these, so it is said twice
    if (
      /^\r?\n/.test(text) &&
      /^(?:pre|textarea|listing)$/.test(into.localName) &&
      !into.firstChild
    ) {
      text = `\n${text}`;
    }
    into.append(s.doc.createTextNode(text));
  } else if (node.nodeType === Node.ELEMENT_NODE) {
    copyElement(s, node as Element, into, parent, depth, false);
  }
}

/** The box of an element that is not copied, as an empty one of its size, so that the page keeps its shape */
function keepAsBox(s: State, el: Element, into: Element) {
  const rect = el.getBoundingClientRect();
  const box = s.doc.createElementNS(HTML_NS, 'div');
  box.setAttribute('data-snapshot-omitted', el.localName);
  const display = getComputedStyle(el).display;
  box.setAttribute(
    'style',
    `display:${display === 'inline' ? 'inline-block' : display};width:${Math.round(rect.width)}px;height:${Math.round(rect.height)}px;`,
  );
  into.append(box);
  s.counts.boxes[el.localName] = (s.counts.boxes[el.localName] ?? 0) + 1;
}

/** A canvas as the image it shows now */
function copyCanvas(el: HTMLCanvasElement, copy: Element) {
  try {
    const url = el.toDataURL('image/png');
    if (url.length > MAX_CANVAS_URL) return false;
    copy.setAttribute('src', url);
    copy.setAttribute('width', String(el.width));
    copy.setAttribute('height', String(el.height));
    return true;
  } catch {
    // A canvas that has drawn another origin's image gives nothing
    return false;
  }
}

function pseudoOf(
  s: State,
  el: Element,
  which: '::before' | '::after',
  into: Element,
  own: Values,
) {
  const cs = getComputedStyle(el, which);
  const content = pseudoContent(cs.content);
  if (content.kind === 'none') return;
  if (content.kind === 'other') {
    s.counts.pseudoOther++;
    return;
  }
  if (cs.display === 'none') return;
  const span = s.doc.createElementNS(HTML_NS, 'span');
  span.setAttribute('data-snapshot-pseudo', which === '::before' ? 'before' : 'after');
  const values = readValues(cs, undefined);
  const style = declarations(s, values, defaultsOf(s, HTML_NS, 'span'), own, false);
  if (style) span.setAttribute('style', style);
  if (content.text) span.append(s.doc.createTextNode(content.text));
  if (which === '::before') into.prepend(span);
  else into.append(span);
}

function copyElement(
  s: State,
  el: Element,
  into: Element,
  parent: Values | undefined,
  depth: number,
  root: boolean,
) {
  if (el.hasAttribute('data-se-ui')) return;
  const tag = el.localName;
  if (NOT_COPIED_TAGS.has(tag)) return;
  if (++s.count > MAX_SNAPSHOT_ELEMENTS) {
    throw new Stop(`The page is too large to copy (over ${MAX_SNAPSHOT_ELEMENTS} elements)`);
  }
  if ((s.count & 31) === 0 && performance.now() - s.started > SNAPSHOT_BUDGET_MS) {
    throw new Stop('Copying the page took too long');
  }
  if (depth > MAX_DEPTH) throw new Stop(`The page is nested too deep to copy (over ${MAX_DEPTH})`);
  const cs = getComputedStyle(el);
  // Not drawn: not copied, with all that is inside it
  if (cs.display === 'none') return;
  if (KEPT_AS_BOX_TAGS.has(tag)) {
    keepAsBox(s, el, into);
    return;
  }
  const svg = el.namespaceURI === SVG_NS;
  const host = !svg && el.shadowRoot !== null;
  // A canvas is copied as the picture it shows; if that cannot be had it is an empty box
  const asImage = tag === 'canvas';
  let copyTag = tag;
  if (host) copyTag = 'div';
  else if (tag === 'slot') copyTag = 'span';
  else if (asImage) copyTag = 'img';
  const copy = s.doc.createElementNS(svg ? SVG_NS : HTML_NS, copyTag);
  if (asImage && !copyCanvas(el as HTMLCanvasElement, copy)) {
    s.counts.canvases++;
    keepAsBox(s, el, into);
    return;
  }

  const values = readValues(cs, styleMapOf(el), s.known);
  const defaults = defaultsOf(s, svg ? SVG_NS : HTML_NS, copyTag);
  let style = declarations(s, values, defaults, parent, root);
  if (root) {
    // Where the copy is put decides its margins, and what it is drawn on is the page behind it
    style = style.replace(/margin-(?:top|right|bottom|left):[^;]*;/g, '');
    style += 'margin:0;';
    if (!/(?:^|;)background-color:/.test(style)) style += `background-color:${backdropOf(el)};`;
  }
  if (style) copy.setAttribute('style', style);
  if (!asImage) copyAttributes(el, copy, s, svg, root);
  else if (el.id && !root) copy.setAttribute('id', el.id);
  if (host) copy.setAttribute('data-snapshot-host', tag);
  if (tag === 'slot') copy.setAttribute('data-snapshot-slot', '');
  copyControlState(el, copy);
  if (el.id) s.ids.add(el.id);
  if ((el.scrollTop > 0 || el.scrollLeft !== 0) && !/^(?:html|body)$/.test(tag))
    s.counts.scrolled++;
  into.append(copy);

  if (VOID.has(tag) || asImage) return;
  if (tag === 'textarea') {
    const value = (el as HTMLTextAreaElement).value;
    if (value) copy.append(s.doc.createTextNode(/^\r?\n/.test(value) ? `\n${value}` : value));
    return;
  }
  if (!svg) pseudoOf(s, el, '::before', copy, values);
  let children: Node[];
  if (host) children = [...(el.shadowRoot as ShadowRoot).childNodes];
  else if (tag === 'slot') children = (el as HTMLSlotElement).assignedNodes({ flatten: true });
  else children = [...el.childNodes];
  for (const child of children) copyNode(s, child, copy, values, depth + 1);
  if (!svg) pseudoOf(s, el, '::after', copy, values);
}

/** What the page is drawn on behind the element: the first color behind it, or white */
function backdropOf(el: Element): string {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const color = getComputedStyle(node).backgroundColor;
    if (color && color !== 'transparent' && !/^rgba\(.*,\s*0\)$/.test(color)) return color;
  }
  return 'rgb(255, 255, 255)';
}

/** The families a page has loaded as web fonts that the copy asks for by name */
function loadedFamilies(used: Set<string>): string[] {
  const names = new Set<string>();
  try {
    for (const face of document.fonts) {
      if (face.status !== 'loaded') continue;
      const family = face.family.replace(/^["']|["']$/g, '');
      if (used.has(family.toLowerCase())) names.add(family);
    }
  } catch {
    // A page whose fonts cannot be listed
  }
  return [...names].sort();
}

/** A page of the browser's own, with no style of the page, that the defaults are read in */
function blankPage() {
  const frame = document.createElement('iframe');
  // With no script, and as invisible as a box that is drawn can be (a box that is not drawn has no style)
  frame.setAttribute('sandbox', 'allow-same-origin');
  frame.setAttribute('data-se-ui', '');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText =
    'position:fixed;left:-10000px;top:0;width:800px;height:600px;border:0;visibility:hidden;pointer-events:none';
  // Not the body: the editor watches it
  document.documentElement.append(frame);
  return frame;
}

/** The snapshot of what `root` draws, or why there is none */
export function snapshotOf(root: Element): Snapshot | { error: string } {
  if (typeof root.computedStyleMap !== 'function') {
    return { error: 'This browser cannot read styles the way a snapshot needs (computedStyleMap)' };
  }
  if (root.querySelector('[data-se-placeholder]')) {
    return {
      error: 'A component on the page has not loaded or has failed: copy again when it shows',
    };
  }
  if (root.getElementsByTagName('*').length > MAX_SNAPSHOT_ELEMENTS) {
    return { error: `The page is too large to copy (over ${MAX_SNAPSHOT_ELEMENTS} elements)` };
  }
  if (getComputedStyle(root).display === 'none') return { error: 'Nothing on the page is drawn' };
  const frame = blankPage();
  try {
    const win = frame.contentWindow;
    const doc = frame.contentDocument;
    if (!win || !doc?.body) return { error: 'The page could not be read' };
    const s: State = {
      doc: document.implementation.createHTMLDocument(''),
      base: document.baseURI,
      counts: emptyCounts(),
      started: performance.now(),
      count: 0,
      ids: new Set(),
      uses: [],
      families: new Set(),
      known: new Set(),
      defaults: new Map(),
      inheriting: readValues(win.getComputedStyle(doc.body), styleMapOf(doc.body)),
      probe: { win, doc },
    };
    const holder = s.doc.createElementNS(HTML_NS, 'div');
    copyElement(s, root, holder, undefined, 0, true);
    const top = holder.firstElementChild;
    if (!top) return { error: 'Nothing on the page is drawn' };
    s.counts.missingUse = s.uses.filter((id) => !s.ids.has(id)).length;
    s.counts.fonts = loadedFamilies(s.families);
    s.counts.unknownProperties = SNAPSHOT_PROPERTIES.map((p) => p.name).filter(
      (name) => !s.known.has(name),
    );
    const html = top.outerHTML;
    if (html.length > MAX_SNAPSHOT_HTML) {
      return { error: `The page is too large to copy (over ${MAX_SNAPSHOT_HTML} characters)` };
    }
    const rect = root.getBoundingClientRect();
    return {
      html,
      width: Math.max(1, Math.ceil(rect.width)),
      height: Math.max(1, Math.ceil(rect.height)),
      notes: snapshotNotes(s.counts),
    };
  } catch (error) {
    if (error instanceof Stop) return { error: error.message };
    throw error;
  } finally {
    frame.remove();
  }
}
