// htmlSnapshot, the tags that reset what they inherit: a probe of every HTML tag in a blank page. The
// body is given a mark for each of the 67 inherited properties the snapshot reads (a value that no
// tag's own rule is likely to have); a tag "ignores" a property when its value is not its parent's,
// and the snapshot cannot tell it from inheriting ("ambiguous") when, in an unmarked blank page, it
// is also what a plain element has. The tags with such a property are `RESETS_INHERITED` in
// packages/addon/src/preview/snapshot.ts: the list below is the same list (a unit test holds
// the two together), so this flow fails when the browser's rules and the set drift apart.
// Needs no server and writes nothing: it makes its own page. Chromium only decides (the snapshot
// refuses a browser without `computedStyleMap`); in another browser it reports the difference.
async (page) => {
  const out = { failed: [], data: {} };
  try {
    await (async () => {
      const expect = (name, condition, detail) => {
        if (!condition) out.failed.push(detail === undefined ? name : `${name}: ${JSON.stringify(detail)}`);
      };
      // RESETS_INHERITED begin
      const EXPECTED = ["bdi","button","dialog","dir","input","marquee","mark","menu","optgroup","rt","ruby","select","table","textarea","ul"];
      // RESETS_INHERITED end
      const PROPS = ["color", "visibility", "font-family", "font-size", "font-weight", "font-style", "font-stretch", "font-variant-caps", "font-variant-numeric", "font-feature-settings", "font-variation-settings", "font-kerning", "line-height", "letter-spacing", "word-spacing", "text-align", "text-align-last", "text-indent", "text-transform", "text-shadow", "text-underline-offset", "text-wrap-style", "white-space", "word-break", "overflow-wrap", "hyphens", "tab-size", "direction", "writing-mode", "text-orientation", "list-style-type", "list-style-position", "list-style-image", "fill", "fill-opacity", "stroke", "stroke-width", "stroke-opacity", "stroke-linecap", "stroke-linejoin", "stroke-dasharray", "stroke-dashoffset", "border-collapse", "border-spacing", "caption-side", "empty-cells", "accent-color", "color-scheme", "quotes", "-webkit-font-smoothing", "text-rendering", "font-variant-ligatures", "line-break", "text-underline-position", "text-decoration-skip-ink", "image-rendering", "print-color-adjust", "fill-rule", "clip-rule", "text-anchor", "marker-start", "marker-mid", "marker-end", "paint-order", "shape-rendering", "-webkit-text-fill-color", "-webkit-text-security"];
      const TAGS = ["a", "abbr", "acronym", "address", "area", "article", "aside", "audio", "b", "bdi", "bdo", "big", "blockquote", "body", "br", "button", "canvas", "caption", "center", "cite", "code", "col", "colgroup", "data", "datalist", "dd", "del", "details", "dfn", "dialog", "dir", "div", "dl", "dt", "em", "embed", "fieldset", "figcaption", "figure", "font", "footer", "form", "frameset", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hgroup", "hr", "i", "iframe", "img", "input", "ins", "kbd", "label", "legend", "li", "main", "map", "mark", "marquee", "menu", "meter", "nav", "nobr", "object", "ol", "optgroup", "option", "output", "p", "picture", "pre", "progress", "q", "rp", "rt", "ruby", "s", "samp", "search", "section", "select", "slot", "small", "span", "strike", "strong", "sub", "summary", "sup", "table", "tbody", "td", "template", "textarea", "tfoot", "th", "thead", "time", "tr", "tt", "u", "ul", "var", "video", "wbr", "xmp", "listing", "plaintext", "rb", "rtc", "noscript", "param", "source", "track", "html", "head", "title", "meta", "link", "base", "style", "script", "frame", "noframes", "noembed", "applet", "basefont", "bgsound", "blink", "image", "keygen", "menuitem", "multicol", "nextid", "spacer", "portal", "fencedframe", "selectedcontent", "svg"];
      const WRAP = { td: ['table','tbody','tr'], th: ['table','tbody','tr'], tr: ['table','tbody'], thead: ['table'], tbody: ['table'], tfoot: ['table'], caption: ['table'], colgroup: ['table'], col: ['table','colgroup'], li: ['ul'], option: ['select'], optgroup: ['select'], dt: ['dl'], dd: ['dl'], summary: ['details'], legend: ['fieldset'], rt: ['ruby'], rp: ['ruby'] };
      const MARK = { 'color': 'rgb(1, 2, 3)', 'letter-spacing': '5px', 'word-spacing': '7px', 'text-transform': 'uppercase', 'text-indent': '9px', 'text-shadow': 'rgb(4, 5, 6) 1px 1px 1px', 'line-height': '33px', 'text-align': 'right', 'font-size': '23px', 'font-family': 'Georgia', 'font-weight': '300', 'font-style': 'italic', 'white-space': 'pre', 'direction': 'rtl', 'cursor': 'help', 'visibility': 'hidden', 'list-style-type': 'square', 'font-variant-caps': 'small-caps', 'text-decoration-line': 'underline', 'writing-mode': 'vertical-rl', 'pointer-events': 'none', 'user-select': 'none', 'text-rendering': 'optimizeLegibility', 'font-kerning': 'none', 'word-break': 'break-all', 'overflow-wrap': 'anywhere', 'hyphens': 'auto', 'tab-size': '9', 'caption-side': 'bottom', 'border-collapse': 'collapse', 'border-spacing': '9px', 'empty-cells': 'hide', 'quotes': '"a" "b"', 'accent-color': 'red', 'color-scheme': 'dark', 'fill': 'rgb(7, 8, 9)', 'stroke': 'rgb(9, 8, 7)', 'list-style-position': 'inside', 'list-style-image': 'none', 'orphans': '7', 'widows': '7', 'text-align-last': 'right', 'text-justify': 'inter-word', 'text-underline-position': 'under', 'text-emphasis-style': 'dot', 'text-emphasis-color': 'rgb(1, 1, 1)', 'font-variant-ligatures': 'none', 'font-variant-numeric': 'tabular-nums', 'font-variant-east-asian': 'jis78', 'font-stretch': '75%', 'font-size-adjust': '0.5', 'font-optical-sizing': 'none', 'font-synthesis-weight': 'none', 'font-feature-settings': '"liga" 0', 'font-variation-settings': '"wght" 300', 'image-rendering': 'pixelated', 'paint-order': 'stroke', 'shape-rendering': 'crispEdges', 'stroke-width': '4px', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'fill-opacity': '0.5', 'stroke-opacity': '0.5', 'text-anchor': 'middle', 'dominant-baseline': 'middle', 'line-break': 'anywhere', 'text-wrap-mode': 'nowrap', 'text-wrap-style': 'balance', 'white-space-collapse': 'preserve', 'hyphenate-character': '"x"', 'ruby-position': 'under', 'ruby-align': 'center', 'text-size-adjust': '50%', 'print-color-adjust': 'exact', 'forced-color-adjust': 'none', 'caret-color': 'rgb(1, 1, 1)', 'scrollbar-color': 'rgb(1, 1, 1) rgb(2, 2, 2)', 'scrollbar-width': 'thin', 'interactivity': 'inert', 'text-underline-offset': '3px', 'text-orientation': 'upright', 'stroke-dasharray': '3', 'stroke-dashoffset': '3px', '-webkit-font-smoothing': 'antialiased', 'text-decoration-skip-ink': 'none', 'fill-rule': 'evenodd', 'clip-rule': 'evenodd', 'marker-start': 'url(#m)', 'marker-mid': 'url(#m)', 'marker-end': 'url(#m)', '-webkit-text-fill-color': 'rgb(9, 9, 9)', '-webkit-text-security': 'square' };
      const VARIANTS = [];
      const MATHML = ['math', 'mi', 'mo', 'mn', 'ms', 'mtext', 'mspace', 'mrow', 'mfrac', 'msqrt', 'mroot', 'mstyle', 'merror', 'mpadded', 'mphantom', 'msub', 'msup', 'msubsup', 'munder', 'mover', 'munderover', 'mmultiscripts', 'mprescripts', 'none', 'mtable', 'mtr', 'mtd', 'maction', 'semantics', 'annotation', 'annotation-xml', 'menclose', 'mglyph'];
      const SVG = ['svg', 'g', 'path', 'text', 'tspan', 'textPath', 'foreignObject', 'use', 'symbol', 'marker', 'pattern', 'mask', 'clipPath', 'defs', 'image', 'switch', 'a', 'linearGradient', 'radialGradient', 'stop', 'filter', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'title', 'desc', 'view'];
      const NS = { svg: 'http://www.w3.org/2000/svg', math: 'http://www.w3.org/1998/Math/MathML' };
      for (const tag of MATHML) VARIANTS.push({ name: `math:${tag}`, tag, ns: NS.math, attrs: {}, outer: [] });
      for (const tag of SVG) VARIANTS.push({ name: `svg:${tag}`, tag, ns: NS.svg, attrs: {}, outer: [] });
      for (const tag of TAGS) VARIANTS.push({ name: tag, tag, attrs: {}, outer: WRAP[tag] ?? [] });
      for (const t of ['text', 'checkbox', 'radio', 'submit', 'button', 'reset', 'range', 'color', 'file', 'number', 'password', 'search', 'date', 'image', 'hidden']) VARIANTS.push({ name: `input[type=${t}]`, tag: 'input', attrs: { type: t }, outer: [] });
      VARIANTS.push({ name: 'a[href]', tag: 'a', attrs: { href: '#' }, outer: [] }, { name: 'area[href]', tag: 'area', attrs: { href: '#' }, outer: ['map'] }, { name: 'select[multiple]', tag: 'select', attrs: { multiple: '' }, outer: [] }, { name: 'details[open]', tag: 'details', attrs: { open: '' }, outer: [] }, { name: 'dialog[open]', tag: 'dialog', attrs: { open: '' }, outer: [] }, { name: 'button[disabled]', tag: 'button', attrs: { disabled: '' }, outer: [] }, { name: 'input[disabled]', tag: 'input', attrs: { disabled: '' }, outer: [] }, { name: 'bdo[dir=rtl]', tag: 'bdo', attrs: { dir: 'rtl' }, outer: [] }, { name: 'p[dir=rtl]', tag: 'p', attrs: { dir: 'rtl' }, outer: [] }, { name: 'optgroup[disabled]', tag: 'optgroup', attrs: { disabled: '' }, outer: ['select'] }, { name: 'option[disabled]', tag: 'option', attrs: { disabled: '' }, outer: ['select'] });
      // Contexts: lists in lists, tables in cells, nested inline tags, headings in sections
      for (const [name, outer, tag] of [['ul>li>ul', ['ul', 'li'], 'ul'], ['ul>li>ol', ['ul', 'li'], 'ol'], ['ol>li>ul', ['ol', 'li'], 'ul'], ['ol>li>ol', ['ol', 'li'], 'ol'], ['menu>li>ul', ['menu', 'li'], 'ul'], ['ul>li>menu', ['ul', 'li'], 'menu'], ['ul>li>dir', ['ul', 'li'], 'dir'], ['ul>li>ul>li>ul', ['ul', 'li', 'ul', 'li'], 'ul'], ['dir>li>ul', ['dir', 'li'], 'ul'], ['table>td>table', ['table', 'tbody', 'tr', 'td'], 'table'], ['blockquote>blockquote', ['blockquote'], 'blockquote'], ['q>q', ['q'], 'q'], ['form>input', ['form'], 'input'], ['pre>code', ['pre'], 'code'], ['b>b', ['b'], 'b'], ['small>small', ['small'], 'small'], ['sup>sup', ['sup'], 'sup'], ['h1 in section', ['section'], 'h1'], ['h1 in article', ['article'], 'h1'], ['h1 in nav', ['nav'], 'h1'], ['aside>h1', ['aside'], 'h1']]) VARIANTS.push({ name, tag, attrs: {}, outer });

      const result = await page.evaluate(({ PROPS, VARIANTS, MARK }) => {
        const wrap = (names, inner) => { let el = inner; for (let i = names.length - 1; i >= 0; i--) { const w = document.createElement(names[i]); w.append(el); el = w; } return el; };
        const read = (e) => { const cs = getComputedStyle(e); return Object.fromEntries(PROPS.map((p) => [p, cs.getPropertyValue(p)])); };
        const known = PROPS.filter((p) => { const probe = document.createElement('div'); document.body.append(probe); const ok = getComputedStyle(probe).getPropertyValue(p) !== ''; probe.remove(); return ok; });
        const ambiguous = {};
        for (const v of VARIANTS) {
          let blank;
          let marked;
          for (const phase of ['blank', 'marked']) {
            document.body.removeAttribute('style');
            document.body.textContent = '';
            if (phase === 'marked') for (const [k, val] of Object.entries(MARK)) document.body.style.setProperty(k, val);
            const el = v.ns ? document.createElementNS(v.ns, v.tag) : document.createElement(v.tag);
            for (const [k, val] of Object.entries(v.attrs)) el.setAttribute(k, val);
            document.body.append(wrap(v.outer, el));
            const own = read(el);
            const parent = read(el.parentElement ?? document.body);
            const body = read(document.body);
            if (phase === 'blank') blank = { own, body }; else marked = { own, parent };
          }
          for (const p of known) {
            if (marked.own[p] !== marked.parent[p] && blank.own[p] === blank.body[p]) (ambiguous[v.ns ? v.name : v.tag] ??= new Set()).add(p);
          }
        }
        return { known: known.length, ambiguous: Object.fromEntries(Object.entries(ambiguous).map(([k, v]) => [k, [...v]])) };
      }, { PROPS, VARIANTS, MARK });
      const browser = page.context().browser().browserType().name();
      const found = Object.keys(result.ambiguous).filter((t) => !t.includes(':')).sort();
      const foundMath = Object.keys(result.ambiguous).filter((t) => t.startsWith('math:')).map((t) => t.slice(5)).sort();
      const svgProperties = [...new Set(Object.entries(result.ambiguous).filter(([t]) => t.startsWith('svg:')).flatMap(([, v]) => v))].sort();
      out.data = { browser, tags: TAGS.length, variants: VARIANTS.length, known: result.known, found, foundMath: foundMath.length, svgProperties, properties: result.ambiguous };
      expect('the browser knows the inherited properties that the snapshot reads', browser !== 'chromium' || result.known === PROPS.length, [result.known, PROPS.length]);
      if (browser === 'chromium') {
        const expected = [...EXPECTED].sort();
        // Every MathML element is read in the reset mode in snapshot.ts (`math` resets the font style and weight, the spacing, the indent and the direction; the others the writing mode)
        // (`mtr` is the one that takes its parent's writing mode; it is read in the reset mode as well, which writes a value only when the parent or the blank page has another)
        expect('every MathML element but `mtr` resets something that it would inherit', JSON.stringify(foundMath) === JSON.stringify(MATHML.filter((t) => t !== 'mtr').sort()), { without: MATHML.filter((t) => !foundMath.includes(t)) });
        // SVG's three: the browser gives them the same value whatever the page says (an `inherit` is read as `auto`), so a copy cannot get them wrong
        expect('the SVG elements reset only the three underline properties', JSON.stringify(svgProperties) === JSON.stringify(['text-decoration-skip-ink', 'text-underline-offset', 'text-underline-position']), svgProperties);
        expect('the tags that reset what they inherit are the set in snapshot.ts', JSON.stringify(found) === JSON.stringify(expected), { missing: expected.filter((t) => !found.includes(t)), unexpected: found.filter((t) => !expected.includes(t)) });
      }
    })();
  } catch (error) {
    out.failed.push(`threw: ${String(error?.message ?? error).slice(0, 400)}`);
  }
  return out;
}
