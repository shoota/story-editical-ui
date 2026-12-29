// What a snapshot of the canvas has to carry (feature `htmlSnapshot`), one of each. Plain elements
// with their own style, so that nothing but the snapshot decides how they look.
//
//   layout     a flex row, a grid with auto-fill columns, a grid item placed from the end (-1), a block
//              centred by `margin: auto`, a float, an absolute box with insets, a table, lists
//   text       a web font (@font-face with a local source), a unitless line-height, a text shadow
//   generated  ::before and ::after with a string, an empty box, an attribute, a counter
//   controls   a typed input, a checkbox, a select, a textarea, a password with a value
//   scroll     a container that is scrolled
//   pictures   a canvas, an SVG with a gradient and `use` (one inside the story, one outside it),
//              a data image, an image from another address, a background from each
//   elements   a custom element with a shadow root and slots, an iframe, a video
//   outside    a portal in <body> (not in the story's root)
//
// `Hostile` has what must not be in a copy: handlers, scripts, javascript: and data: links, a link
// to a style sheet. `Big` has 1,500 rows (a time to measure), `TooBig` has more elements than a
// snapshot reads, `Deep` is nested deeper than one reads, `Huge` is a text longer than may be copied.
//
// Used by e2e/flows/34-snapshot-*.js: copy this file into examples/radix-themes/src/screens/ before
// a run and delete it afterwards. Another address is http://127.0.0.1:6099 (the flow serves it and
// counts what asks for it).
import { createElement, type ReactElement, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

export default { title: 'Screens/SnapTemp' };

const RED =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGO4IyeHFTEMLQkAid1GAXiz9RcAAAAASUVORK5CYII=';
const GREEN =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEElEQVR4nGOQW2ADRwzEcQCUow+hIao+JAAAAABJRU5ErkJggg==';

const css = `
@font-face { font-family: SnapWebFont; src: local("Helvetica Neue"), local("Arial"), local("Helvetica"); font-display: block; }
.snap { font-family: system-ui, sans-serif; font-size: 14px; color: #223; width: 100%; max-width: 640px; padding: 12px; box-sizing: border-box; background: #fafaf5; }
.snap .row { display: flex; gap: 8px; align-items: center; margin-bottom: 8px; }
.snap .row > div { flex: 1 1 0; padding: 6px; background: #dde; border-radius: 6px; }
.snap .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(90px, 1fr)); gap: 6px; margin-bottom: 8px; }
.snap .grid > div { background: #cde; padding: 4px; }
.snap .grid > .end { grid-column-start: -1; background: #ecd; }
.snap .centred { width: 50%; margin: 0 auto 8px; background: #def; padding: 4px; text-align: center; }
.snap .float { float: right; width: 60px; height: 30px; background: #fd8; }
.snap .abs-parent { position: relative; height: 40px; background: #eee; margin-bottom: 8px; }
.snap .abs { position: absolute; inset: 6px 10px 6px auto; width: 60px; background: #8cf; }
.snap table { border-collapse: collapse; margin-bottom: 8px; }
.snap td, .snap th { border: 1px solid #889; padding: 2px 6px; }
.snap ul { list-style: square; margin: 0 0 8px; }
.snap ol { margin: 0 0 8px; }
.snap .webfont { font-family: SnapWebFont, serif; letter-spacing: 1.5px; text-transform: uppercase; line-height: 1.7; text-shadow: 1px 1px 0 #aab; font-variant-numeric: tabular-nums; }
.snap .before::before { content: "\\2192 "; color: #c33; }
.snap .after::after { content: ""; display: block; width: 24px; height: 4px; background: #33c; }
.snap .attr::before { content: attr(data-x); color: #393; }
.snap .counter::before { content: counter(snap) ". "; }
.snap a.plain { text-decoration: none; color: inherit; }
.snap td.top { vertical-align: baseline; }
.snap .small { font-size: 14px; }
.snap .small h2 { font-size: 1.5rem; margin: 0 0 4px; }
.snap .bar::after { content: ""; display: block; height: 2px; background: #c33; }
.snap .nopseudo::before { content: "PSEUDO-HIDDEN"; display: none; }
#storybook-root { margin: 5px 7px; }
.snap input.flat { margin: 0; }
.snap .scroller { height: 48px; overflow: auto; border: 1px solid #889; margin-bottom: 8px; }
.snap .bg-data { height: 20px; background: url(${GREEN}) repeat; margin-bottom: 8px; }
.snap .bg-far { height: 20px; background: url(http://127.0.0.1:6099/bg.png) repeat; margin-bottom: 8px; }
.snap svg { display: block; margin-bottom: 8px; }
`;

const registered = typeof customElements !== 'undefined' && customElements.get('snap-card');
if (typeof customElements !== 'undefined' && !registered) {
  customElements.define(
    'snap-card',
    class extends HTMLElement {
      constructor() {
        super();
        this.attachShadow({ mode: 'open' }).innerHTML =
          '<style>:host{display:block;border:2px solid #2a6;padding:6px;margin-bottom:8px}.in{color:#2a6;font-weight:700}</style><div class="in"><slot name="title"></slot>: <slot></slot></div>';
      }
    },
  );
}

export const Rich = {
  render: () => {
    const scroller = useRef<HTMLDivElement>(null);
    const typed = useRef<HTMLInputElement>(null);
    const canvas = useRef<HTMLCanvasElement>(null);
    const noise = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
      // A picture that does not compress: its data URL is longer than a snapshot keeps
      const noisy = noise.current?.getContext('2d');
      if (noisy) {
        const image = noisy.createImageData(300, 300);
        let seed = 12345;
        for (let i = 0; i < image.data.length; i++) {
          seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
          image.data[i] = i % 4 === 3 ? 255 : (seed >> 16) & 255;
        }
        noisy.putImageData(image, 0, 0);
      }
      // A web font that is loaded and that nothing in the page uses
      const unused = new FontFace('SnapUnusedFont', 'local("Arial")');
      document.fonts.add(unused);
      void unused.load();
      if (scroller.current) scroller.current.scrollTop = 30;
      // What a person typed is not in the markup the page was written with
      if (typed.current) typed.current.value = 'typed by a person';
      const context = canvas.current?.getContext('2d');
      if (context) {
        context.fillStyle = '#c3c';
        context.fillRect(0, 0, 40, 20);
      }
    }, []);
    return (
      <div className="snap" data-testid="snap-root" style={{ counterReset: 'snap 4' }}>
        <style>{css}</style>
        <div className="row">
          <div>One</div>
          <div style={{ flex: '2 1 0' }}>Two, twice as wide</div>
          <div>Three</div>
        </div>
        <div className="grid">
          <div>a</div>
          <div>b</div>
          <div>c</div>
          <div className="end">end</div>
        </div>
        <div className="centred">Half the width, centred by auto margins</div>
        <div className="abs-parent">
          <div className="float">float</div>
          <div className="abs">abs</div>
        </div>
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th colSpan={2}>Values</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="top">x</td>
              <td>1</td>
              <td>2</td>
            </tr>
          </tbody>
        </table>
        <ul>
          <li>square</li>
          <li>bullets</li>
        </ul>
        <ol start={3}>
          <li>third</li>
          <li>fourth</li>
        </ol>
        <p className="webfont">Web font, spaced and shadowed 0123</p>
        <p className="before">Before with a string</p>
        <p className="after">After with an empty box</p>
        <p className="attr" data-x="[from an attribute] ">
          Before with an attribute
        </p>
        <p className="counter">Before with a counter</p>
        <p className="bar">With a bar that is as wide as the box</p>
        <p className="nopseudo">Before that is not drawn</p>
        <p>
          <a className="plain" href="#here">
            a link that looks like text
          </a>{' '}
          <a href="#here">a link that looks like a link</a>
        </p>
        <p>
          <a href="mailto:snap@example.com">mail link</a> <a href="tel:+15550100">phone link</a>{' '}
          <a href="/snap-relative/page">relative link</a>{' '}
          <span style={{ color: 'rgb(0, 0, 0)' }}>
            <a href="#black">a link in black text</a>
          </span>
          <span style={{ display: 'none' }}>HIDDEN-TEXT-THAT-IS-NOT-DRAWN</span>
          <span hidden>HIDDEN-BY-ATTRIBUTE</span>
        </p>
        <pre className="lead">{'\nfirst line after a break\nsecond line'}</pre>
        <div className="small">
          <h2>A heading of 24px in text of 14px</h2>
        </div>
        <p>
          <input ref={typed} type="text" defaultValue="written in the markup" aria-label="text" />{' '}
          <input className="flat" type="checkbox" defaultChecked aria-label="check" />{' '}
          <select defaultValue="b" aria-label="pick">
            <option value="a">A</option>
            <option value="b">B</option>
          </select>{' '}
          <input type="password" defaultValue="secret-value" aria-label="password" />
        </p>
        <textarea defaultValue={'\nline one\nline two'} rows={3} aria-label="notes" />
        <div ref={scroller} className="scroller">
          <div style={{ height: 120 }}>Scrolled content: top, then a long way down</div>
        </div>
        <canvas ref={canvas} id="snapcanvas" width={40} height={20} />
        <canvas
          ref={noise}
          id="snapnoise"
          width={300}
          height={300}
          style={{ width: 30, height: 30 }}
        />
        <canvas id="snapbigcanvas" width={2500} height={2000} style={{ width: 50, height: 40 }} />
        <svg width="140" height="40" viewBox="0 0 140 40">
          <defs>
            <linearGradient id="snapg">
              <stop offset="0" stopColor="#f60" />
              <stop offset="1" stopColor="#06f" />
            </linearGradient>
            <symbol id="snapsym" viewBox="0 0 10 10">
              <circle cx="5" cy="5" r="4" fill="#393" />
            </symbol>
          </defs>
          <rect x="0" y="0" width="80" height="40" fill="url(#snapg)" />
          <use href="#snapsym" x="90" y="0" width="20" height="20" />
          <use href="#snapoutside" x="115" y="0" width="20" height="20" />
          <image href="http://127.0.0.1:6099/svgimg.png" x="80" y="20" width="10" height="10" />
          <a href="#svglink">
            <text x="95" y="38" fontSize="9" fill="#333">
              svg link
            </text>
          </a>
        </svg>
        <p>
          <img src={RED} width={16} height={16} alt="red" />{' '}
          <img src="http://127.0.0.1:6099/pic.png" width={16} height={16} alt="far" />{' '}
          <img
            src="http://127.0.0.1:6099/low.png"
            srcSet="http://127.0.0.1:6099/high.png 1x, http://127.0.0.1:6099/high2.png 2x"
            width={16}
            height={16}
            alt="set"
          />
        </p>
        <div className="bg-data" />
        <div className="bg-far" />
        {createElement(
          'snap-card',
          null,
          <span slot="title">Card</span>,
          'Light text in the default slot',
        )}
        <iframe
          title="inner"
          srcDoc="<p>inside</p>"
          width={120}
          height={40}
          style={{ marginLeft: 30, verticalAlign: 'top' }}
        />
        <video width={100} height={50} style={{ borderRadius: 8, marginLeft: 12 }} />
        {createPortal(
          <div
            data-testid="snap-portal"
            style={{ position: 'fixed', right: 8, bottom: 8, padding: 6, background: '#fc0' }}
          >
            Portal (in the body, outside the story)
          </div>,
          document.body,
        )}
        {createPortal(
          <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
            <symbol id="snapoutside" viewBox="0 0 10 10">
              <rect width="10" height="10" fill="#c33" />
            </symbol>
          </svg>,
          document.body,
        )}
      </div>
    );
  },
};

// Elements that markup cannot make: other cases of a name, raw text, an SVG that animates a link
function Made() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    const html = 'http://www.w3.org/1999/xhtml';
    const svgNs = 'http://www.w3.org/2000/svg';
    const made: Element[] = [];
    const add = (parent: Element, ns: string, name: string, text?: string) => {
      const el = document.createElementNS(ns, name);
      if (text) el.textContent = text;
      parent.append(el);
      made.push(el);
      return el;
    };
    add(
      host,
      html,
      'xmp',
      '</xmp><img src="http://127.0.0.1:6099/xmp.png" onerror="window.__pwn=\'xmp\'">',
    );
    add(host, html, 'noembed', '</noembed><img src="http://127.0.0.1:6099/noembed.png">');
    add(host, html, 'SCRIPT', "window.__pwn='SCRIPT'");
    add(host, html, 'STYLE', '@import url(http://127.0.0.1:6099/upper.css);');
    const svg = add(host, svgNs, 'svg');
    svg.setAttribute('width', '40');
    svg.setAttribute('height', '10');
    add(svg, svgNs, 'Script', "window.__pwn='svgScript'");
    const link = add(svg, svgNs, 'a');
    link.setAttribute('href', '#here');
    const animate = add(link, svgNs, 'animate');
    animate.setAttribute('attributeName', 'href');
    animate.setAttribute('values', "javascript:window.__pwn='animate'");
    const rect = add(svg, svgNs, 'rect');
    rect.setAttribute('width', '10');
    rect.setAttribute('height', '10');
    rect.setAttribute('fill', '\\75rl(javascript:window.__pwn=1)');
    // A formula: the parser reads a few HTML names inside it as elements of another namespace, so what
    // is raw text in HTML (`xmp`, `noembed`, `noframes`) is not, and a copy that is parsed again could
    // turn text into markup. Each has a string in it that is an image with a handler
    const mathNs = 'http://www.w3.org/1998/Math/MathML';
    const evil = (name: string) =>
      `</${name}><img src="http://127.0.0.1:6099/${name}.png" onerror="window.__pwn='${name}'">`;
    const math = add(host, mathNs, 'math');
    const mtext = add(math, mathNs, 'mtext', 'in a formula');
    const glyph = add(mtext, mathNs, 'mglyph');
    const annotation = add(math, mathNs, 'annotation-xml');
    // Attributes that a formula takes: the one that lays it out is kept, the ones that load, run or make
    // a place where a parser reads HTML (`encoding`) are not
    math.setAttribute('display', 'block');
    math.setAttribute('href', "javascript:window.__pwn='mathhref'");
    math.setAttribute('onclick', "window.__pwn='mathclick'");
    math.setAttribute('definitionURL', 'http://127.0.0.1:6099/definition');
    annotation.setAttribute('encoding', 'text/html');
    mtext.setAttribute('mathvariant', 'bold');
    for (const holder of [glyph, annotation, mtext]) {
      for (const name of ['xmp', 'noembed', 'noframes', 'style', 'title', 'textarea']) {
        add(holder, html, name, evil(name));
        add(holder, mathNs, name, evil(name));
      }
      add(
        holder,
        html,
        'div',
        '<img src="http://127.0.0.1:6099/text.png" onerror="window.__pwn=\'text\'">',
      );
    }
    // Elements of another namespace that have the name of an HTML element that has a value, slotted
    // nodes or a picture (`textarea`, `slot`, `canvas`): they have none of them, and are copied as they are
    for (const name of ['textarea', 'slot', 'canvas', 'img', 'input', 'option', 'a']) {
      add(math, mathNs, name, `a ${name} in a formula`);
      add(svg, svgNs, name, `a ${name} in an SVG`);
    }
    return () => made.forEach((el) => el.remove());
  }, []);
  return <div ref={ref} data-testid="snap-made" />;
}

export const Hostile = {
  render: () => (
    <div data-testid="snap-hostile" style={{ padding: 8, font: '14px system-ui' }}>
      <Made />
      <div
        data-testid="snap-inject"
        style={{
          fontFamily:
            '"a url(http://127.0.0.1:6099/inj;position:fixed;inset:0;z-index:9;background:red) b", sans-serif',
        }}
      >
        quoted
      </div>
      <p>
        <input type="file" aria-label="a file" />{' '}
        <input type="text" aria-label="long value" defaultValue={'x'.repeat(12_000)} />{' '}
        <textarea aria-label="typed notes" defaultValue="written in the markup" />
      </p>
      <map name="snapmap">
        <area
          shape="rect"
          coords="0,0,10,10"
          href="http://127.0.0.1:6099/area"
          alt="area"
          style={{ display: 'block', width: 10, height: 10 }}
        />
      </map>
      <img src="data:text/html,<b>x</b>" alt="unsafe source" width={10} height={10} />
      <svg width="30" height="10">
        <rect width="10" height="10" fill="url(javascript:window.__pwn='fill')" />
        <rect x="12" width="10" height="10" fill="url(http://127.0.0.1:6099/paint.svg#p)" />
      </svg>
      <a href="#">just a hash</a>{' '}
      <span data-testid="snap-odd">{'half\uD83D pair and form\fdeed'}</span>
      <img src="x" alt="broken" onError={() => ((window as any).__pwn = 'onerror')} />
      <a href="javascript:void((window.__pwn='href'))">javascript link</a>{' '}
      <a href="data:text/html,<b>x</b>">data link</a>{' '}
      <a href="https://example.com/fine" target="_blank" rel="noreferrer">
        a fine link
      </a>
      <div onClick={() => ((window as any).__pwn = 'click')}>handler</div>
      <div
        dangerouslySetInnerHTML={{
          __html:
            '<script>window.__pwn="script"</script>' +
            '<style>.snap-evil{background:url(http://127.0.0.1:6099/evil.png)}</style>' +
            '<link rel="stylesheet" href="http://127.0.0.1:6099/x.css">' +
            '<meta http-equiv="content-language" content="en">' +
            '<object data="javascript:window.__pwn=\'object\'" width="30" height="20"></object>' +
            '<embed src="http://127.0.0.1:6099/e.swf" width="30" height="20">' +
            '<form action="javascript:window.__pwn=\'form\'"><input type="image" src="http://127.0.0.1:6099/i.png" alt="img"></form>' +
            '<svg width="60" height="20" onload="window.__pwn=\'svg\'"><script>window.__pwn="svgscript"</script>' +
            '<a href="javascript:window.__pwn=\'svga\'"><text x="0" y="14" onclick="window.__pwn=\'text\'">svg text</text></a></svg>' +
            '<div class="snap-evil" style="width:40px;height:10px" data-x="1" contenteditable="true">styled</div>' +
            '<div style="width:40px;height:10px;background-image:url(javascript:window.__pwn=\'bg\')">js bg</div>',
        }}
      />
    </div>
  ),
};

export const Big = {
  render: () => (
    <ul data-testid="snap-big" style={{ margin: 0, padding: 8, font: '12px system-ui' }}>
      {Array.from({ length: 750 }, (_, i) => (
        <li key={i} style={{ color: i % 2 ? '#336' : '#633', padding: '1px 4px' }}>
          Row {i} <b>bold</b>
        </li>
      ))}
    </ul>
  ),
};

const nest = (depth: number): ReactElement =>
  depth === 0 ? <b>bottom</b> : <div style={{ padding: 1 }}>{nest(depth - 1)}</div>;

export const Deep = {
  render: () => <div data-testid="snap-deep">{nest(230)}</div>,
};

export const Huge = {
  render: () => <p data-testid="snap-huge">{'word '.repeat(220_000)}</p>,
};

export const TooBig = {
  render: () => (
    <div data-testid="snap-toobig">
      {Array.from({ length: 4100 }, (_, i) => (
        <i key={i} />
      ))}
    </div>
  ),
};

// A page whose pseudo-elements, with its elements, are more than a snapshot reads
export const Pseudos = {
  render: () => (
    <div data-testid="snap-pseudos">
      <style>{'.sp::before { content: "x"; } .sp::after { content: "y"; }'}</style>
      {Array.from({ length: 2500 }, (_, i) => (
        <i key={i} className="sp" />
      ))}
    </div>
  ),
};

// A component that has not loaded: the editor puts a placeholder in its place
export const Placeholder = {
  render: () => (
    <div data-testid="snap-placeholder">
      <div data-se-placeholder="">not loaded</div>
    </div>
  ),
};

// Nothing set behind the page: what the copy is drawn on is white
export const Plain = {
  render: () => <p data-testid="snap-plain">no background of its own</p>,
};

// A background that the page has behind the canvas
function Backdrop() {
  useEffect(() => {
    const previous = document.body.style.background;
    document.body.style.background = 'rgb(10, 20, 30)';
    return () => {
      document.body.style.background = previous;
    };
  }, []);
  return <p data-testid="snap-backdrop">on a dark page</p>;
}

export const Backed = { render: () => <Backdrop /> };

// A page of a size that is not whole px (the page is as high as it is long, here more than the window)
export const Tiny = {
  render: () => (
    <div data-testid="snap-tiny">
      <style>{'#storybook-root { width: 100.5px; margin: 0; }'}</style>
      <div style={{ height: 1200.25 }}>x</div>
    </div>
  ),
};
