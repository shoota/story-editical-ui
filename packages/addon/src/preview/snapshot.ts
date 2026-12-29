import {
  cleanCssValue,
  emptyCounts,
  KEPT_AS_BOX_TAGS,
  keepAttribute,
  MAX_CANVAS_PIXELS,
  MAX_CANVAS_URL,
  MAX_SNAPSHOT_ELEMENTS,
  MAX_SNAPSHOT_HTML,
  NOT_COPIED_TAGS,
  pseudoContent,
  SNAPSHOT_AS_STYLED,
  SNAPSHOT_BUDGET_MS,
  SNAPSHOT_CURRENT_COLOR,
  SNAPSHOT_OWN_COLOR,
  SNAPSHOT_PROPERTIES,
  type Snapshot,
  type SnapshotCounts,
  SVG_ANIMATION_TAGS,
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
const MATHML_NS = 'http://www.w3.org/1998/Math/MathML';
const MAX_DEPTH = 200;
/** Elements with no content: nothing is put in them */
const VOID = new Set(['img', 'input', 'br', 'hr', 'wbr', 'area', 'col', 'embed', 'meta', 'source']);
/** What the copy of a root does not write: where it is put decides its margins */
const ROOT_SKIP: ReadonlySet<string> = new Set([
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
]);
/** What the empty box of an element that is not copied gets from its size, not from its style */
const BOX_SIZE: ReadonlySet<string> = new Set(['display', 'width', 'height', 'box-sizing']);

/**
 * Tags whose own rules in the browser reset what an element would inherit, where a blank page
 * cannot tell: what the browser gives the tag there is what the blank page's text has. The list was
 * made by marking every inherited property on the body of a blank page and reading each HTML tag in
 * its contexts (nested lists, a cell, a field, with the attributes the copy keeps): these are the
 * tags where some property ignores the parent and is, in an unmarked blank page, what a plain
 * element has (measured in Chromium). A button, input, select and textarea reset the color, the
 * font, the letter and word spacing, the line height, the case, the indent and the shadow of the
 * text; a table resets the indent and `border-collapse`; a `mark` and a `dialog` reset the color; a
 * `ul`, `menu` and `dir` reset the marker (`disc`, and `circle` when nested); an `optgroup` the
 * white space; `bdi` the direction; a `marquee` the alignment; an `rt` the line height and the
 * alignment; a `ruby` the indent. (Not here: `ol`, whose `decimal` is not what the blank page's text
 * has, and `option`, whose white space is not either, so the tag's value is not mistaken for an
 * inherited one.) A page that makes one of them inherit (a CSS reset: `button { color: inherit }`,
 * `ul { list-style: none }`) looks, in a blank page, like a tag that inherits anyway, and the value
 * would be left out of the copy. (Every MathML element is read the same way, in its own namespace:
 * `math` resets the font style and weight, the spacing, the indent and the direction, and the others
 * the writing mode.)
 */
export const RESETS_INHERITED: ReadonlySet<string> = new Set([
  'button',
  'input',
  'select',
  'textarea',
  'optgroup',
  'table',
  'mark',
  'dialog',
  'ul',
  'menu',
  'dir',
  'bdi',
  'marquee',
  'rt',
  'ruby',
]);

/** The attributes that the browser's own rules key on (a link that has an address is `:any-link`) */
const PROBE_ATTRIBUTES = ['href', 'type', 'dir', 'multiple', 'disabled', 'open'] as const;
/** What a tag is inside, in the browser's own rules: a cell is aligned as its row is */
const PROBE_PARENTS: Record<string, string[]> = {
  td: ['table', 'tbody', 'tr'],
  th: ['table', 'tbody', 'tr'],
  tr: ['table', 'tbody'],
  thead: ['table'],
  tbody: ['table'],
  tfoot: ['table'],
  caption: ['table'],
  colgroup: ['table'],
  col: ['table', 'colgroup'],
  li: ['ul'],
  option: ['select'],
  optgroup: ['select'],
  dt: ['dl'],
  dd: ['dl'],
  summary: ['details'],
  legend: ['fieldset'],
  rt: ['ruby'],
  rp: ['ruby'],
};

class Stop extends Error {}

interface State {
  doc: Document;
  base: string;
  counts: SnapshotCounts;
  started: number;
  count: number;
  /** The characters written so far (text, attributes, styles, pictures), to stop before a page is read for ever */
  chars: number;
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

const tooLarge = () =>
  new Stop(`The page is too large to copy (over ${MAX_SNAPSHOT_HTML} characters)`);

/** Another element is written: there are not many of them, and not for long */
function tick(s: State) {
  if (++s.count > MAX_SNAPSHOT_ELEMENTS) {
    throw new Stop(`The page is too large to copy (over ${MAX_SNAPSHOT_ELEMENTS} elements)`);
  }
  if ((s.count & 31) === 0) late(s);
}

function late(s: State) {
  if (performance.now() - s.started > SNAPSHOT_BUDGET_MS) {
    throw new Stop('Copying the page took too long');
  }
}

/** Characters are written: what is written is not more than may be copied, whatever the page holds */
function spend(s: State, length: number) {
  s.chars += length;
  if (s.chars > MAX_SNAPSHOT_HTML) throw tooLarge();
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

/**
 * What the same tag is in a blank page: what an element needs no style for. It is read as the
 * copy will be (`like` is the copy, with the attributes it has: a link with an address is
 * underlined and blue, a checkbox has margins, a cell is aligned as its row is)
 */
function defaultsOf(s: State, namespace: string | null, tag: string, like?: Element): Values {
  const attributes: Array<[string, string]> = [];
  for (const name of PROBE_ATTRIBUTES) {
    const value = like?.getAttribute(name);
    if (value !== null && value !== undefined)
      attributes.push([name, name === 'href' ? '#' : value]);
  }
  const key = `${namespace} ${tag} ${attributes.map(([name, value]) => `${name}=${value}`).join(' ')}`;
  const kept = s.defaults.get(key);
  if (kept) return kept;
  const doc = s.probe.doc;
  const element = doc.createElementNS(namespace, tag);
  for (const [name, value] of attributes) element.setAttribute(name, value);
  let outer: Element = element;
  const around = namespace === HTML_NS ? PROBE_PARENTS[tag] : undefined;
  if (around) {
    let inner: Element | undefined;
    for (const name of around) {
      const wrapper = doc.createElementNS(HTML_NS, name);
      if (inner) inner.append(wrapper);
      else outer = wrapper;
      inner = wrapper;
    }
    inner?.append(element);
  }
  doc.body.append(outer);
  const values = readValues(s.probe.win.getComputedStyle(element), styleMapOf(element));
  outer.remove();
  s.defaults.set(key, values);
  return values;
}

const clip = (text: string, length: number) =>
  text.length > length ? text.slice(0, length) : text;

interface Mode {
  /** The tag resets some of what it would inherit (`RESETS_INHERITED`): its inherited values are left out only when both ways give them */
  resets?: boolean;
  /** Only what is not inherited (an empty box has no text) */
  own?: boolean;
  /** What is not written, whatever it is */
  skip?: ReadonlySet<string>;
}

/**
 * What a border that has no width needs no style or color for. A reset writes `border: 0 solid` on
 * every element, and the width is the tag's own (0, as the style is `none` there): written as the
 * style alone, in a copy, the width becomes `medium` (3px) and every box gets a border
 */
const BORDER_SIDES = ['top', 'right', 'bottom', 'left'] as const;

/** The declarations that an element needs: what is not what the same tag or its parent has */
export function declarations(
  s: State,
  values: Values,
  defaults: Values,
  parent: Values | undefined,
  root: boolean,
  mode?: Mode,
): string {
  let text = '';
  const unseen = new Set<string>();
  for (const side of BORDER_SIDES) {
    // `hidden` has no width either, and is not the same as none: in a table that collapses its
    // borders it takes the place of the borders next to it
    if (values[`border-${side}-width`] === '0px' && values[`border-${side}-style`] !== 'hidden') {
      unseen.add(`border-${side}-style`);
      unseen.add(`border-${side}-color`);
    }
  }
  for (const { name, inherited } of SNAPSHOT_PROPERTIES) {
    if (mode?.skip?.has(name) || unseen.has(name)) continue;
    if (mode?.own && inherited) continue;
    const value = values[name];
    if (!value) continue;
    // What is the element's own color unless the page says another
    if (SNAPSHOT_OWN_COLOR.has(name) && value === values.color) continue;
    // The root is written with all that is inherited, so that it does not take it from where it is put
    // What the element has if the copy says nothing: the parent's, for what is inherited, unless
    // the tag's own rules in the browser set it (a field's font, a link's color, a heading's size:
    // those are not taken from the parent), and then the tag's, which is only known for a parent
    // that has what the blank page's has (a heading is 1.5 times its parent's size, not 24px); the
    // tag's, for the rest; and for what is `currentcolor` unless the page says another (the tag's
    // rules have it as the color: a field's border has its own), the element's own color
    const reference = inherited
      ? root
        ? undefined
        : defaults[name] !== s.inheriting[name]
          ? parent?.[name] === s.inheriting[name]
            ? defaults[name]
            : undefined
          : parent?.[name]
      : SNAPSHOT_CURRENT_COLOR.has(name) && defaults[name] === defaults.color
        ? values.color
        : defaults[name];
    if (inherited && mode?.resets) {
      // What the parent has, and what the tag has in a blank page, both give it: nothing to write
      if (value === defaults[name] && value === parent?.[name]) continue;
    } else if (value === reference) continue;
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
  spend(s, kept.length);
  if (/^https?:/i.test(kept) && kind === 'image') s.counts.addresses++;
  return kept;
}

function copyAttributes(
  el: Element,
  copy: Element,
  s: State,
  svg: boolean,
  mathml: boolean,
  root: boolean,
) {
  const tag = el.localName.toLowerCase();
  for (const name of el.getAttributeNames()) {
    if (name.startsWith('data-se-')) continue;
    // Where the copy is put has its own ids
    if (root && name === 'id') continue;
    // Set below from what the control holds now, not from what it was written with
    if (tag === 'input' && (name === 'value' || name === 'checked')) continue;
    if (tag === 'option' && name === 'selected') continue;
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
          spend(s, kept.length);
          if (/^https?:/i.test(kept)) s.counts.addresses++;
          copy.setAttribute('src', kept);
        }
      }
      continue;
    }
    if (!keepAttribute(name, svg, mathml)) continue;
    let value = el.getAttribute(name) ?? '';
    if (svg) {
      // An SVG's attributes are read as style by the browser, which reads an escape as what it spells
      if (value.includes('\\')) {
        s.counts.unsafe++;
        continue;
      }
      if (/url\(/i.test(value)) {
        const cleaned = cleanCssValue(value, s.base);
        if (cleaned.value === undefined) {
          s.counts.unsafe++;
          continue;
        }
        s.counts.addresses += cleaned.external;
        value = cleaned.value;
      }
    }
    spend(s, name.length + value.length);
    copy.setAttribute(name, value);
  }
}

/** What a control holds now, written the way markup says it */
function copyControlState(el: Element, copy: Element, s: State) {
  if (el instanceof HTMLInputElement) {
    if (el.type === 'checkbox' || el.type === 'radio') {
      if (el.checked) copy.setAttribute('checked', '');
    } else if (el.type !== 'password' && el.type !== 'file' && el.value) {
      // A password is not something to leave in a copy
      const value = clip(el.value, 10_000);
      spend(s, value.length);
      copy.setAttribute('value', value);
    }
  } else if (el instanceof HTMLOptionElement) {
    if (el.selected) copy.setAttribute('selected', '');
  }
}

function copyNode(s: State, node: Node, into: Element, parent: Values, depth: number) {
  if (node.nodeType === Node.TEXT_NODE) {
    let text = (node as Text).data;
    spend(s, text.length);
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

/**
 * The box of an element that is not copied, as an empty one of its size, so that the page keeps its
 * shape: it keeps where it was put (position, margins, float, its place in a flex or a grid), as
 * well as its size
 */
function keepAsBox(s: State, el: Element, into: Element, parent: Values | undefined) {
  const rect = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  const box = s.doc.createElementNS(HTML_NS, 'div');
  box.setAttribute('data-snapshot-omitted', el.localName.toLowerCase());
  const own = declarations(
    s,
    readValues(cs, styleMapOf(el), s.known),
    defaultsOf(s, HTML_NS, 'div'),
    parent,
    false,
    { own: true, skip: BOX_SIZE },
  );
  const display = cs.display === 'inline' ? 'inline-block' : cs.display;
  const style = `${own}display:${display};box-sizing:border-box;width:${Math.round(rect.width)}px;height:${Math.round(rect.height)}px;`;
  spend(s, style.length);
  box.setAttribute('style', style);
  into.append(box);
  s.counts.boxes[el.localName.toLowerCase()] =
    (s.counts.boxes[el.localName.toLowerCase()] ?? 0) + 1;
}

/** A canvas as the image it shows now */
function copyCanvas(el: HTMLCanvasElement, copy: Element, s: State) {
  // Its picture is made before it is known how big that is: not for a canvas that is too large
  if (el.width * el.height > MAX_CANVAS_PIXELS) return false;
  try {
    const url = el.toDataURL('image/png');
    late(s);
    if (url.length > MAX_CANVAS_URL) return false;
    spend(s, url.length);
    copy.setAttribute('src', url);
    copy.setAttribute('width', String(el.width));
    copy.setAttribute('height', String(el.height));
    return true;
  } catch (error) {
    if (error instanceof Stop) throw error;
    // A canvas that has drawn another origin's image gives nothing
    return false;
  }
}

const px = (value: string) => Number.parseFloat(value) || 0;

/**
 * Whether a block is as wide as what it is in. Its width was then most likely not given (`auto`),
 * and written as the pixels it came to it would stay that wide in a page of another width. A
 * pseudo-element can only be read as the layout used it: there is no way to read it as it was styled
 */
function fillsHost(cs: CSSStyleDeclaration, host: Element, hostStyle: CSSStyleDeclaration) {
  if (!/^(?:block|list-item|flow-root)$/.test(cs.display)) return false;
  if (cs.position === 'absolute' || cs.position === 'fixed' || cs.float !== 'none') return false;
  if (!/^(?:block|list-item|flow-root)$/.test(hostStyle.display)) return false;
  const padding =
    cs.boxSizing === 'border-box'
      ? 0
      : px(cs.paddingLeft) + px(cs.paddingRight) + px(cs.borderLeftWidth) + px(cs.borderRightWidth);
  const outer = px(cs.width) + padding + px(cs.marginLeft) + px(cs.marginRight);
  const inner = host.clientWidth - px(hostStyle.paddingLeft) - px(hostStyle.paddingRight);
  return inner > 0 && Math.abs(outer - inner) < 0.5;
}

function pseudoOf(
  s: State,
  el: Element,
  which: '::before' | '::after',
  into: Element,
  own: Values,
  hostStyle: CSSStyleDeclaration,
) {
  const cs = getComputedStyle(el, which);
  const content = pseudoContent(cs.content);
  if (content.kind === 'none') return;
  if (content.kind === 'other') {
    s.counts.pseudoOther++;
    return;
  }
  if (cs.display === 'none') return;
  tick(s);
  const span = s.doc.createElementNS(HTML_NS, 'span');
  span.setAttribute('data-snapshot-pseudo', which === '::before' ? 'before' : 'after');
  const values = readValues(cs, undefined);
  const defaults = defaultsOf(s, HTML_NS, 'span');
  // A pseudo-element can only be read as the layout used it, so what the layout decided is not written
  // as if the style had said it
  if (values.transform === 'none') values['transform-origin'] = defaults['transform-origin'];
  if (values.perspective === 'none') values['perspective-origin'] = defaults['perspective-origin'];
  // `auto` is answered as `0px` where it makes no difference
  for (const name of ['min-width', 'min-height']) {
    if (values[name] === '0px') values[name] = defaults[name];
  }
  if (values['line-height'] === hostStyle.lineHeight) values['line-height'] = own['line-height'];
  if (fillsHost(cs, el, hostStyle)) values.width = defaults.width;
  const style = declarations(s, values, defaults, own, false);
  spend(s, style.length);
  if (style) span.setAttribute('style', style);
  if (content.text) {
    spend(s, content.text.length);
    span.append(s.doc.createTextNode(content.text));
  }
  if (which === '::before') into.prepend(span);
  else into.append(span);
}

/** Whether a background color is the one that an element with none has */
const isTransparent = (color: string | undefined, none: string | undefined) =>
  !color || color === none;

function copyElement(
  s: State,
  el: Element,
  into: Element,
  parent: Values | undefined,
  depth: number,
  root: boolean,
) {
  if (el.hasAttribute('data-se-ui')) return;
  // A name is looked up in lower case: an element made with `createElementNS` keeps the case it was
  // given, and a parser reads `SCRIPT` as `script`
  const name = el.localName;
  const tag = name.toLowerCase();
  if (NOT_COPIED_TAGS.has(tag)) return;
  const svg = el.namespaceURI === SVG_NS;
  // A formula is made in its own namespace: its tags have rules in the browser that an HTML element of
  // the same name does not (`math` has `letter-spacing: normal`, whatever its parent has)
  const mathml = el.namespaceURI === MATHML_NS;
  // What an HTML element of a name has (a value, slotted nodes, a picture) an SVG or MathML element of
  // the same name has not: a `textarea` made in the MathML namespace is an element like any other
  const html = el.namespaceURI === HTML_NS;
  if (svg && SVG_ANIMATION_TAGS.has(tag)) {
    s.counts.animations++;
    return;
  }
  tick(s);
  if (depth > MAX_DEPTH) throw new Stop(`The page is nested too deep to copy (over ${MAX_DEPTH})`);
  const cs = getComputedStyle(el);
  // Not drawn: not copied, with all that is inside it
  if (cs.display === 'none') return;
  if (KEPT_AS_BOX_TAGS.has(tag)) {
    keepAsBox(s, el, into, parent);
    return;
  }
  const host = !svg && el.shadowRoot !== null;
  // A canvas is copied as the picture it shows; if that cannot be had it is an empty box
  const asImage = html && tag === 'canvas';
  // An SVG's names have capitals (`linearGradient`); an HTML element is written in lower case
  let copyTag = svg || mathml ? name : tag;
  if (host) copyTag = 'div';
  else if (html && tag === 'slot') copyTag = 'span';
  else if (asImage) copyTag = 'img';
  const namespace = svg ? SVG_NS : mathml ? MATHML_NS : HTML_NS;
  const copy = s.doc.createElementNS(namespace, copyTag);
  if (asImage && !copyCanvas(el as HTMLCanvasElement, copy, s)) {
    s.counts.canvases++;
    keepAsBox(s, el, into, parent);
    return;
  }
  // The attributes first: what the tag is in a blank page is read with the ones that the copy has
  if (!asImage) copyAttributes(el, copy, s, svg, mathml, root);
  else if (el.id && !root) copy.setAttribute('id', el.id);

  const values = readValues(cs, styleMapOf(el), s.known);
  const defaults = defaultsOf(s, namespace, copyTag, copy);
  let style = declarations(
    s,
    values,
    defaults,
    parent,
    root,
    root
      ? { skip: ROOT_SKIP }
      : mathml || (!svg && RESETS_INHERITED.has(tag))
        ? { resets: true }
        : undefined,
  );
  if (root) {
    // Where the copy is put decides its margins, and what it is drawn on is the page behind it
    style += 'margin:0;';
    if (isTransparent(values['background-color'], defaults['background-color'])) {
      style += `background-color:${backdropOf(el)};`;
    }
  }
  spend(s, style.length);
  if (style) copy.setAttribute('style', style);
  if (host) copy.setAttribute('data-snapshot-host', tag);
  if (html && tag === 'slot') copy.setAttribute('data-snapshot-slot', '');
  copyControlState(el, copy, s);
  if (el.id) s.ids.add(el.id);
  if ((el.scrollTop > 0 || el.scrollLeft !== 0) && !/^(?:html|body)$/.test(tag))
    s.counts.scrolled++;
  into.append(copy);

  if (VOID.has(tag) || asImage) return;
  if (html && tag === 'textarea') {
    const value = (el as HTMLTextAreaElement).value;
    spend(s, value.length);
    if (value) copy.append(s.doc.createTextNode(/^\r?\n/.test(value) ? `\n${value}` : value));
    return;
  }
  if (!svg) pseudoOf(s, el, '::before', copy, values, cs);
  let children: Node[];
  if (host) children = [...(el.shadowRoot as ShadowRoot).childNodes];
  else if (html && tag === 'slot')
    children = (el as HTMLSlotElement).assignedNodes({ flatten: true });
  else children = [...el.childNodes];
  for (const child of children) copyNode(s, child, copy, values, depth + 1);
  if (!svg) pseudoOf(s, el, '::after', copy, values, cs);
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

const NOT_DRAWN_TAGS = new Set([
  'script',
  'style',
  'noscript',
  'template',
  'head',
  'title',
  'meta',
  'link',
]);

/**
 * What the page draws in the body beside the story's root: a dialog, a popover, a menu and a
 * tooltip are drawn there, by a portal, and a copy of the root has none of them. Counted by the
 * elements that have a box (the guards a library puts there to move the focus have none)
 */
function drawnOutside(root: Element): number {
  let count = 0;
  for (const child of document.body.children) {
    if (
      child.contains(root) ||
      child.hasAttribute('data-se-ui') ||
      NOT_DRAWN_TAGS.has(child.localName) ||
      child.classList.contains('sb-wrapper') ||
      child.id === 'storybook-docs' ||
      child.id === 'storybook-highlights-root'
    ) {
      continue;
    }
    const box = child.getBoundingClientRect();
    if (box.width > 0 && box.height > 0 && getComputedStyle(child).display !== 'none') count++;
  }
  return count;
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
      chars: 0,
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
    s.counts.outside = drawnOutside(root);
    s.counts.missingUse = s.uses.filter((id) => !s.ids.has(id)).length;
    s.counts.fonts = loadedFamilies(s.families);
    s.counts.unknownProperties = SNAPSHOT_PROPERTIES.map((p) => p.name).filter(
      (name) => !s.known.has(name),
    );
    const html = top.outerHTML;
    if (html.length > MAX_SNAPSHOT_HTML) return { error: tooLarge().message };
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
