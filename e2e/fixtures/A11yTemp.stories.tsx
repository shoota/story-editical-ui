// Pages for the accessibility outline (feature `a11yOutline`). Every element that is judged has an
// id, so that a flow can find it again and compare what the addon said with what Chromium's own
// accessibility tree says (CDP `Accessibility.getFullAXTree`) and with where the real Tab key goes.
//   Landmarks  every implicit and explicit landmark role, the ones that depend on the place or the
//              name (header, footer, section, form), written roles (several words, other case) and
//              every way to hide an element
//   Headings   h1-h6, role=heading with and without aria-level, aria-level on an h2, empty
//              headings, a skipped level, names from children, every way to hide an element
//   Tabs       what Tab stops on and what it does not, positive tabindex, radio groups, details,
//              contenteditable, an element that is hidden from assistive technology but not from Tab
//   Names      the accessible name of each kind of control, by every source that is common
//   Media      audio, video, an iframe and an image map: counted, not looked into
//   Shadow     a shadow tree: counted, not entered
//   Portal     a modal dialog that is drawn in the body, beside the story's root
//   Late       a heading that comes in 6 s late, and a heading that a button changes
//   Cycle      aria-labelledby that points at itself and at each other, 5,000 ids, a huge name,
//              markup written as a name
//   Deep       1,000 elements inside each other (Chromium itself crashes at 2,000 in layout)
//   Many       25,000 elements, more than the check will walk
//   Scroller   three buttons in a box that scrolls (the labels follow what is inside it)
//   Buttons    2,000 buttons, more than the check will work out the names of
// Used by e2e/flows/25-a11y-*.js, which copy this file into examples/radix-themes/src/screens/ and
// delete it again.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export default { title: 'Screens/A11yTemp' };

// Sets an attribute exactly as written, which React would turn into a number
const raw = (value: string) => (element: HTMLElement | null) =>
  element?.setAttribute('tabindex', value);
const hidden = { display: 'none' } as const;
const invisible = { visibility: 'hidden' } as const;

export const Landmarks = () => (
  <div id="lm-root" style={{ fontFamily: 'sans-serif', width: 480 }}>
    <header id="lm-banner">Site header</header>
    <nav id="lm-nav" aria-label="Main">
      <a href="#a">One</a>
    </nav>
    <aside id="lm-aside">Aside</aside>
    <main id="lm-main">
      <header id="lm-main-header">A header inside main</header>
      <section id="lm-section">A section without a name</section>
      <section id="lm-section-named" aria-label="Details">
        A section with a name
      </section>
      <section id="lm-section-labelled" aria-labelledby="lm-section-title">
        <h2 id="lm-section-title">Labelled by a heading</h2>
      </section>
      <article id="lm-article">
        <footer id="lm-article-footer">A footer inside an article</footer>
      </article>
      <form id="lm-form"></form>
      <form id="lm-form-named" aria-label="Sign up"></form>
      <div id="lm-search" role="search">
        Search
      </div>
      <search id="lm-search-element">The search element</search>
      <div id="lm-multi" role="banner navigation">
        Two words
      </div>
      <div id="lm-foo" role="foo main">
        An unknown word first
      </div>
      <div id="lm-upper" role="NAVIGATION" aria-label="Upper case">
        Upper case
      </div>
      <div id="lm-region" role="region" aria-label="Written region">
        Region
      </div>
      <div id="lm-region-bare" role="region">
        Region without a name
      </div>
      <nav id="lm-nav-hidden" hidden aria-label="Hidden by the attribute">
        x
      </nav>
      <nav id="lm-nav-none" style={hidden} aria-label="Hidden by display">
        x
      </nav>
      <nav id="lm-nav-aria" aria-hidden="true" aria-label="Hidden by aria-hidden">
        x
      </nav>
      <nav id="lm-nav-invisible" style={invisible} aria-label="Hidden by visibility">
        x
      </nav>
      <nav id="lm-nav-inert" inert aria-label="Inert">
        x
      </nav>
    </main>
    <footer id="lm-contentinfo">Site footer</footer>
  </div>
);

// Rules that an earlier review asked about: a `section` with only a `title`, an `aria-hidden`
// written in capitals, and a `header` and a `footer` inside an element that has `role="main"`
export const Rules = () => (
  <div id="rl-root" style={{ fontFamily: 'sans-serif', width: 480 }}>
    <section id="rl-section-title" title="Titled section">
      <p>Text</p>
    </section>
    <div {...({ 'aria-hidden': 'TRUE' } as Record<string, string>)}>
      <nav id="rl-nav-upper-hidden" aria-label="Upper hidden">
        <a href="#a">Link</a>
      </nav>
    </div>
    <div id="rl-role-main" role="main">
      <header id="rl-header-in-role-main">Header</header>
      <footer id="rl-footer-in-role-main">Footer</footer>
    </div>
  </div>
);

export const Headings = () => (
  <div id="hd-root" style={{ fontFamily: 'sans-serif', width: 480 }}>
    <h1 id="hd-1">Title</h1>
    <h2 id="hd-2">Section</h2>
    <h4 id="hd-4">A skipped level</h4>
    <div id="hd-role" role="heading">
      A role without a level
    </div>
    <div id="hd-role5" role="heading" aria-level={5}>
      A role with a level
    </div>
    <h2 id="hd-h2-3" aria-level={3}>
      An h2 written as a 3
    </h2>
    <h3 id="hd-empty"></h3>
    <h3 id="hd-blank"> </h3>
    <h2 id="hd-parts">
      <span>Two</span> <span>parts</span>
    </h2>
    <h6 id="hd-image">
      <img alt="Logo in a heading" width={10} height={10} />
    </h6>
    <h2 id="hd-hidden" hidden>
      Hidden by the attribute
    </h2>
    <h2 id="hd-none" style={hidden}>
      Hidden by display
    </h2>
    <h2 id="hd-aria" aria-hidden="true">
      Hidden by aria-hidden
    </h2>
    <h2 id="hd-invisible" style={invisible}>
      Hidden by visibility
    </h2>
    <h2 id="hd-inert" inert>
      Inert
    </h2>
    <div role="presentation">
      <h2 id="hd-in-presentation">Inside a presentation</h2>
    </div>
    <h1 id="hd-1b">A second h1</h1>
  </div>
);

export const Tabs = () => (
  <div id="tb-root" style={{ fontFamily: 'sans-serif', width: 480 }}>
    <div id="tb-d4" tabIndex={2}>
      Two
    </div>
    <div id="tb-d5" tabIndex={1}>
      One
    </div>
    <a id="tb-link" href="#a">
      Link
    </a>
    <a id="tb-nolink">Not a link</a>
    <form id="tb-form-a">
      <input id="tb-fa1" type="radio" name="pair" aria-label="A one" />
      <input id="tb-fa2" type="radio" name="pair" aria-label="A two" />
    </form>
    <form id="tb-form-b">
      <input id="tb-fb1" type="radio" name="pair" aria-label="B one" />
      <input id="tb-fb2" type="radio" name="pair" aria-label="B two" />
    </form>
    <button id="tb-button">Button</button>
    <button id="tb-disabled" disabled>
      Disabled
    </button>
    <input id="tb-text" aria-label="Text" />
    <input id="tb-hidden-input" type="hidden" />
    <input id="tb-check" type="checkbox" aria-label="Check" />
    <input id="tb-r1" type="radio" name="g1" aria-label="R1" />
    <input id="tb-r2" type="radio" name="g1" defaultChecked aria-label="R2" />
    <input id="tb-r3" type="radio" name="g1" aria-label="R3" />
    <input id="tb-h1" type="radio" name="g2" aria-label="H1" />
    <input id="tb-h2" type="radio" name="g2" aria-label="H2" />
    <input id="tb-single" type="radio" aria-label="A radio with no name" />
    <select id="tb-select" aria-label="Select">
      <option>a</option>
    </select>
    <textarea id="tb-textarea" aria-label="Textarea" />
    <div id="tb-editable" contentEditable suppressContentEditableWarning>
      Editable
    </div>
    <div id="tb-zero" tabIndex={0}>
      Zero
    </div>
    <div id="tb-minus" tabIndex={-1}>
      Minus one
    </div>
    <div id="tb-weird" ref={raw('3abc')}>
      Parsed as 3
    </div>
    <div id="tb-bad" ref={raw('abc')}>
      Not a number
    </div>
    <div id="tb-huge" ref={raw('99999999999')}>
      Outside the range
    </div>
    <details id="tb-closed">
      <summary id="tb-closed-summary">Closed</summary>
      <button id="tb-closed-button">Inside a closed details</button>
    </details>
    <details id="tb-open" open>
      <summary id="tb-open-summary">Open</summary>
      <button id="tb-open-button">Inside an open details</button>
    </details>
    <div inert>
      <button id="tb-inert">Inert</button>
    </div>
    <button id="tb-none" style={hidden}>
      Display none
    </button>
    <button id="tb-invisible" style={invisible}>
      Visibility hidden
    </button>
    <button id="tb-aria" aria-hidden="true">
      Hidden from assistive technology
    </button>
    <label id="tb-label" tabIndex={0}>
      A label that is a stop
    </label>
    <svg width="20" height="20">
      <a id="tb-svg" href="#a">
        <rect width="20" height="20" />
      </a>
    </svg>
    <button id="tb-popover" popoverTarget="tb-pop">
      Popover
    </button>
    <div id="tb-pop" popover="auto">
      Popover
    </div>
    <fieldset disabled>
      <button id="tb-fieldset">In a disabled fieldset</button>
    </fieldset>
    <img id="tb-img" alt="" width={10} height={10} />
  </div>
);

export const Names = () => (
  <div id="nm-root" style={{ fontFamily: 'sans-serif', width: 480 }}>
    <button id="nm-text">Save</button>
    <button id="nm-none" role="none">
      Presented
    </button>
    <a id="nm-link-none" href="#a" role="presentation">
      Still a link
    </a>
    <button id="nm-none-disabled" role="none" disabled>
      Disabled and presented
    </button>
    <button id="nm-none-minus" role="none" tabIndex={-1}>
      Presented and focusable by script
    </button>
    <img id="nm-img-none" role="presentation" alt="decoration" width={10} height={10} />
    <span id="nm-span-none" role="none">
      Plain
    </span>
    <button id="nm-aria" aria-label="Close">
      x
    </button>
    <button id="nm-empty"></button>
    <button id="nm-icon">
      <svg width="10" height="10" aria-hidden="true">
        <rect width="10" height="10" />
      </svg>
    </button>
    <button id="nm-svg-title">
      <svg id="nm-svg-img" width="10" height="10" role="img" aria-label="Menu">
        <rect width="10" height="10" />
      </svg>
    </button>
    <button id="nm-title" title="From the title"></button>
    <span id="nm-ref">Named by another element</span>
    <button id="nm-labelledby" aria-labelledby="nm-ref"></button>
    <button id="nm-labelledby-hidden" aria-labelledby="nm-hidden-ref"></button>
    <span id="nm-hidden-ref" hidden>
      A hidden name
    </span>
    <button id="nm-two-refs" aria-labelledby="nm-ref nm-text"></button>
    <a id="nm-link" href="#a">
      Read more
    </a>
    <a id="nm-link-image" href="#a">
      <img id="nm-link-img" alt="Home" width={10} height={10} />
    </a>
    <a id="nm-link-empty" href="#a"></a>
    <label htmlFor="nm-input">Email</label>
    <input id="nm-input" type="email" />
    <input id="nm-placeholder" placeholder="Search here" />
    <input id="nm-unlabelled" />
    <input id="nm-number-ph" type="number" placeholder="Quantity" />
    <input id="nm-date" type="date" />
    <input id="nm-file" type="file" />
    <label>
      Wrapped <input id="nm-wrapped" />
    </label>
    <input id="nm-checkbox" type="checkbox" aria-label="Agree" />
    <input id="nm-radio" type="radio" name="nmr" aria-label="Pick" />
    <input id="nm-switch" type="checkbox" role="switch" aria-label="Toggle" />
    <input id="nm-range" type="range" aria-label="Volume" />
    <input id="nm-number" type="number" aria-label="Count" />
    <input id="nm-search" type="search" aria-label="Find" />
    <input id="nm-submit" type="submit" value="Send" />
    <input
      id="nm-image-input"
      type="image"
      alt="Go"
      src="data:image/gif;base64,R0lGODlhAQABAAAAACw="
    />
    <input id="nm-reset" type="reset" />
    <input id="nm-password" type="password" aria-label="Password" />
    <input id="nm-combo" list="nm-list" aria-label="With a list" />
    <datalist id="nm-list">
      <option value="a" />
    </datalist>
    <select id="nm-select" aria-label="Pick one">
      <option>a</option>
    </select>
    <select id="nm-multi" multiple aria-label="Pick several">
      <option>a</option>
    </select>
    <textarea id="nm-textarea" aria-label="Notes" />
    <img id="nm-img" alt="A photo" width={10} height={10} />
    <img id="nm-img-no-alt" width={10} height={10} />
    <img id="nm-img-decor" alt="" width={10} height={10} />
    <div id="nm-role-button" role="button" tabIndex={0}>
      Role button
    </div>
    <div id="nm-role-tab" role="tab" aria-label="Tab one"></div>
    <div id="nm-role-menuitem" role="menuitem">
      Menu item
    </div>
    <fieldset>
      <legend>Legend</legend>
      <input id="nm-in-fieldset" aria-label="In fieldset" />
    </fieldset>
    <dialog id="nm-dialog" open aria-label="A dialog">
      x
    </dialog>
    <iframe id="nm-iframe" title="A frame" srcDoc="<p>x</p>" width={40} height={20} />
    <button id="nm-pseudo" className="nm-pseudo"></button>
    <button id="nm-hidden" hidden aria-label="Hidden"></button>
    <button id="nm-disabled" disabled>
      Disabled
    </button>
    <style>{`.nm-pseudo::before { content: "From a pseudo element"; }`}</style>
  </div>
);

export const Media = () => (
  <div id="md-root" style={{ fontFamily: 'sans-serif', width: 480 }}>
    <audio id="md-audio" controls />
    <video id="md-video" controls width={80} height={40} />
    <video id="md-video-plain" width={80} height={40} />
    <iframe
      id="md-iframe"
      title="A frame"
      srcDoc="<button>inside</button>"
      width={80}
      height={40}
    />
    <img id="md-img" alt="Map" width={40} height={40} useMap="#md-map" />
    <map name="md-map">
      <area id="md-area" shape="rect" coords="0,0,10,10" href="#a" alt="An area" />
    </map>
    <button id="md-button">After</button>
  </div>
);

export const Shadow = () => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = ref.current;
    if (host && !host.shadowRoot) {
      host.attachShadow({ mode: 'open' }).innerHTML =
        '<button id="sh-inner">Inside the shadow</button><h2 id="sh-heading">Shadow heading</h2>';
    }
  }, []);
  return (
    <div id="sh-root" style={{ fontFamily: 'sans-serif', width: 480 }}>
      <h1 id="sh-1">Before</h1>
      <div id="sh-host" ref={ref} />
      <button id="sh-after">After</button>
    </div>
  );
};

export const Portal = () => {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    setOpen(true);
  }, []);
  return (
    <div id="pt-root" style={{ fontFamily: 'sans-serif', width: 480 }}>
      <h1 id="pt-title">Behind the dialog</h1>
      <button id="pt-behind">Behind</button>
      {open &&
        createPortal(
          <dialog
            id="pt-dialog"
            aria-label="Portal dialog"
            ref={(element) => {
              if (element && !element.open) element.showModal();
            }}
          >
            <h2 id="pt-dialog-title">In the dialog</h2>
            <button id="pt-dialog-button">Close</button>
          </dialog>,
          document.body,
        )}
    </div>
  );
};

export const PortalOpen = () => {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    setOpen(true);
  }, []);
  return (
    <div id="po-root" style={{ fontFamily: 'sans-serif', width: 480 }}>
      <h1 id="po-title">Beside the portal</h1>
      {open &&
        createPortal(
          <div id="po-popover" role="dialog" aria-label="Popover">
            <button id="po-button">In the portal</button>
          </div>,
          document.body,
        )}
    </div>
  );
};

export const Late = () => {
  const [late, setLate] = useState(false);
  const [title, setTitle] = useState('First title');
  useEffect(() => {
    const first = setTimeout(() => setLate(true), 6000);
    return () => clearTimeout(first);
  }, []);
  return (
    <div id="lt-root" style={{ fontFamily: 'sans-serif', width: 480 }}>
      <h1 id="lt-title">{title}</h1>
      <button id="lt-change" onClick={() => setTitle('Second title')}>
        Change the title
      </button>
      {late && <h2 id="lt-late">Came in late</h2>}
    </div>
  );
};

export const Cycle = () => {
  const ids = Array.from({ length: 5000 }, (_, index) => `cy-ref-${index}`);
  return (
    <div id="cy-root" style={{ fontFamily: 'sans-serif', width: 480 }}>
      <button id="cy-a" aria-labelledby="cy-b">
        A
      </button>
      <button id="cy-b" aria-labelledby="cy-a">
        B
      </button>
      <button id="cy-self" aria-labelledby="cy-self"></button>
      <button id="cy-many" aria-labelledby={ids.join(' ')}></button>
      <div hidden>
        {ids.map((id) => (
          <span key={id} id={id}>
            word
          </span>
        ))}
      </div>
      <button id="cy-huge">{'W'.repeat(200000)}</button>
      <button id="cy-markup">{'<img src=x onerror=window.__pwned=1>'}</button>
      <button id="cy-newlines">{'one\ntwo\n\n\nthree'}</button>
      <h2 id="cy-heading">{'<b>bold</b> heading'}</h2>
      <button id="cy-ok">Fine</button>
    </div>
  );
};

export const Deep = () => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = ref.current;
    if (!host || host.firstChild) return;
    let node: HTMLElement = host;
    for (let index = 0; index < 1000; index++) {
      const child = document.createElement('div');
      node.appendChild(child);
      node = child;
    }
    const button = document.createElement('button');
    button.id = 'dp-button';
    button.textContent = 'Deep';
    node.appendChild(button);
  }, []);
  return (
    <div id="dp-root" style={{ fontFamily: 'sans-serif', width: 480 }}>
      <h1 id="dp-title">Deep</h1>
      <div id="dp-host" ref={ref} />
    </div>
  );
};

export const Many = () => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = ref.current;
    if (!host || host.firstChild) return;
    let html = '';
    for (let index = 0; index < 25000; index++) {
      html += index % 50 === 0 ? `<button>b${index}</button>` : `<span>s${index}</span>`;
    }
    host.innerHTML = html;
  }, []);
  return (
    <div id="mn-root" style={{ fontFamily: 'sans-serif', width: 480 }}>
      <h1 id="mn-title">Many</h1>
      <div id="mn-host" ref={ref} />
    </div>
  );
};

export const Buttons = () => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = ref.current;
    if (!host || host.firstChild) return;
    host.innerHTML = Array.from({ length: 2000 }, (_, index) => `<button>b${index}</button>`).join(
      '',
    );
  }, []);
  return (
    <div id="bt-root" style={{ fontFamily: 'sans-serif', width: 480 }}>
      <h1 id="bt-title">Buttons</h1>
      <div id="bt-host" ref={ref} />
    </div>
  );
};

export const Scroller = () => (
  <div id="sc-root" style={{ fontFamily: 'sans-serif', width: 480 }}>
    <div id="sc-box" style={{ height: 90, overflow: 'auto', border: '1px solid #999' }}>
      <button id="sc-1" style={{ display: 'block', height: 60, margin: '10px 0' }}>
        One
      </button>
      <button id="sc-2" style={{ display: 'block', height: 60, margin: '10px 0' }}>
        Two
      </button>
      <button id="sc-3" style={{ display: 'block', height: 60, margin: '10px 0' }}>
        Three
      </button>
    </div>
  </div>
);
