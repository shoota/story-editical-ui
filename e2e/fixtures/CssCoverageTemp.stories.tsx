// A screen that uses classes and tokens in every way the coverage check has to tell apart. What each
// name below is worth is written here, and the flows derive their numbers from this comment (not
// from a run).
//
// Tokens (all `--cc-*`, declared in :root). USED means the check lists it as used:
//
//   direct          read by `.cc-box { color }`                                   USED
//   alias-top       read by `.cc-box { padding }`; its value is var(--cc-alias-mid)  USED
//   alias-mid       read by the value of alias-top (written with a comment inside var()) USED
//   alias-leaf      read by the value of alias-mid                                  USED
//   shorthand       in `margin: var(--cc-shorthand) 3px` (a shorthand with a var())  USED
//   fb-a, fb-b      `border-color: var(--cc-fb-a, var(--cc-fb-b))`                  USED, USED
//   fb-c            declared, read by nothing                                       unused
//   inline          `style="row-gap: var(--cc-inline)"` on #cc-inline               USED
//   via-inline      read by `.cc-box { width }`                                      USED
//   via-inline-target  read by `style="--cc-via-inline: var(...)"` on #cc-inline    USED
//   hover-only      `.cc-box:hover { background-color }`: a state is taken off      USED
//   is-hover        `:is(.cc-box:hover) .cc-inner { outline-color }`: a state inside :is() USED
//   off-media       in `@media (min-width: 99999px)`: the page can change what it asks USED
//   print           in `@media print`                                               USED
//   keyframes       in `@keyframes cc-spin`                                         USED
//   container       named by `@container style(--cc-container: dark)`              USED
//   nested          `.cc-box { & .cc-inner { margin-left } }`                        USED
//   nested-decl     `.cc-box { @media (min-width: 1px) { padding-left } }` (declarations of a nested at-rule) USED
//   absent          read by `.cc-absent-element`, which no element has               unused
//   ghost-hover     read by `.cc-ghost:hover`, which no element has                  unused
//   not-taken       read by `svg|rect`, a selector the browser has in a sheet and cannot ask about (`querySelector` throws) USED (counted as in use)
//   body            read by `body { background-color }`                              USED
//   from-html       read by `html { outline-color }`                                 USED
//   portal          read by `.cc-portal`, which is rendered into <body>, outside the root  USED
//   layer           in `@layer cc-layer`                                            USED
//   supports        in `@supports (display: grid)`                                  USED
//   unsupported     in `@supports (not (display: grid))`                            USED
//   string          written in a string (`content: "var(--cc-string)"`)             USED (err towards used)
//   unread          declared, read by nothing                                       unused
//   alias-unread    its value is var(--cc-behind), and nothing reads it             unused
//   behind          read only by alias-unread                                       unused
//
// So there are 32 tokens: 26 used and 6 unused: [absent, alias-unread, behind, fb-c, ghost-hover, unread].
//
// Classes (all `.cc-*`):
//
//   box, inner      on elements                                                     USED
//   svg             on an <svg> and its <rect> (the class list of an SVG element)    USED
//   hidden          on an element with display: none                                USED
//   body            added to <body> by the story (an ancestor of the story's root)   USED
//   v:esc           written `.cc-v\:esc` in the sheet, `class="cc-v:esc"` on an element USED
//   portal          on an element rendered into <body>                              USED
//   responsive      its only rule is in a `@media` that is off                      USED
//   never           in a rule, on no element                                        unused
//   absent-element  in a rule, on no element                                        unused
//   ghost           in `.cc-ghost:hover`, on no element                             unused
//
// So there are 11 classes: 8 used, 3 unused: [absent-element, ghost, never].
//
// The story `Other` has the same style sheet and none of the elements: the rules for `.cc-box`
// match nothing, so only what does not depend on an element is used: keyframes, container,
// not-taken, body, from-html, and is-hover (its rule names a state inside :is(), so it counts
// whether or not an element is there) - 6 tokens, and no class.
//
// `Unreadable` has a style sheet from another origin; `ManyTokens` more custom properties than the
// catalog holds; `ManyElements` more elements than a check reads; `Dense` fewer than it does (40,000).
//
// The stories below are for the forms that a review of the check found (e2e/flows/29-csscoverage-review.js).
// Each has a sheet of its own with `--rv-*` tokens and `rv-*` classes:
//
//   ReviewReads   what must be read although it is not a rule that an element matches. The report is complete.
//     rv-b          read by the value of `--rv-sp\.5` (a name with an escape, not in the catalog), which `.rv-esc { padding }` reads   USED
//     rv-scope      `@scope (.rv-card) { :scope > .rv-title { color } }`, with such elements                    USED
//     rv-scope-far  the same under `@scope (.rv-nothing)`, which no element is: counted as in use (the selector cannot be asked alone)  USED
//     rv-svgattr    `<rect fill="var(--rv-svgattr)">`: an attribute of SVG that the browser reads as a style      USED
//     rv-page       `@page { margin }`                                                                           USED
//     rv-sup        the condition of `@supports (width: var(--rv-sup))`                                          USED
//     rv-if         `style(--rv-if: true)` inside `if()`                                                         USED
//     rv-long       read by a rule whose selector list is over 2,000 characters and matches no element: it cannot be asked, so it counts as in use  USED
//     rv-case       read as `VAR(--rv-case)`: function names are not case-sensitive                              USED
//     rv-unused     declared, read by nothing                                                                    unused
//   So the catalog holds 10 tokens: 9 used and 1 unused.
//
//   ReviewLost    a block the browser keeps no text of: 4 declarations that count (the shorthand with a longhand
//                 in a rule that an element has, the same in an inline style, the same in an `@page`, a function with an
//                 escape in its name) and one that does not (the same shorthand in a rule that no element has). The
//                 report is not complete, and says 4. Its 5 tokens (fn, gone, m, m2, pg) are listed as not used.
//   ReviewShadow  two elements with an open shadow root and one with a closed one (which cannot be seen):
//                 the report says 2 and is not complete.
//   ReviewPending a <link> and an `@import` whose responses are held back by the flow: while they are, the report says
//                 2 style sheets could not be read; when they have loaded, it is complete again, and `rv-pend` and
//                 `rv-imp` (classes of the sheets that came late) are used, and so are the tokens they read.
//                 Two more links are held back and not counted: an alternate style sheet and a disabled one (neither
//                 is applied, so what they hold does not matter).
//   ReviewInline  five elements with a `style` attribute that reads a token, and nothing else of weight: the
//                 clock flow makes the clock run fast for everything but the rules, so only the budget of the
//                 `style` attributes can stop it.
//   ReviewDeep    a rule inside 14 nested `@media`: deeper than the walk goes, so the report says the check stopped
//                 at its limit.
//   ManyEdges     3,000 tokens that each read 70 others: more pairs than the check keeps (200,000), so the report
//                 says the check stopped at its limit.
//
// Used by e2e/flows/29-csscoverage-*.js: copy this file into examples/radix-themes/src/screens/
// before a run and delete it afterwards.

import { type CSSProperties, useEffect } from 'react';
import { createPortal } from 'react-dom';

export default { title: 'Screens/CssCoverageTemp' };

const CSS = `
:root {
  --cc-direct: #111111;
  --cc-unread: #222222;
  --cc-alias-top: var(--cc-alias-mid);
  --cc-alias-mid: var(/* a comment */ --cc-alias-leaf);
  --cc-alias-leaf: 4px;
  --cc-alias-unread: var(--cc-behind);
  --cc-behind: 1px;
  --cc-shorthand: 6px;
  --cc-fb-a: 1px;
  --cc-fb-b: 2px;
  --cc-fb-c: 3px;
  --cc-inline: 5px;
  --cc-via-inline: 1px;
  --cc-via-inline-target: 2px;
  --cc-hover-only: #333333;
  --cc-is-hover: #444444;
  --cc-off-media: 9px;
  --cc-print: 10px;
  --cc-keyframes: 0.5;
  --cc-container: dark;
  --cc-nested: 7px;
  --cc-nested-decl: 8px;
  --cc-absent: 11px;
  --cc-ghost-hover: 12px;
  --cc-not-taken: #555555;
  --cc-body: #f0f0f0;
  --cc-from-html: #666666;
  --cc-portal: 13px;
  --cc-layer: 14px;
  --cc-supports: 15px;
  --cc-unsupported: 16px;
  --cc-string: 17px;
}
.cc-box {
  color: var(--cc-direct);
  padding: var(--cc-alias-top);
  margin: var(--cc-shorthand) 3px;
  border-color: var(--cc-fb-a, var(--cc-fb-b));
  width: var(--cc-via-inline);
}
.cc-box:hover { background-color: var(--cc-hover-only); }
:is(.cc-box:hover) .cc-inner { outline-color: var(--cc-is-hover); }
@media (min-width: 99999px) { .cc-box { margin-top: var(--cc-off-media); } }
@media print { .cc-box { margin-bottom: var(--cc-print); } }
@keyframes cc-spin { from { opacity: var(--cc-keyframes); } to { opacity: 1; } }
@container style(--cc-container: dark) { .cc-box { color: red; } }
.cc-box {
  & .cc-inner { margin-left: var(--cc-nested); }
  @media (min-width: 1px) { padding-left: var(--cc-nested-decl); }
}
.cc-absent-element { color: var(--cc-absent); }
.cc-ghost:hover { color: var(--cc-ghost-hover); }
body { background-color: var(--cc-body); }
html { outline-color: var(--cc-from-html); }
.cc-portal { width: var(--cc-portal); }
@layer cc-layer { .cc-box { margin-right: var(--cc-layer); } }
@supports (display: grid) { .cc-box { gap: var(--cc-supports); } }
@supports (not (display: grid)) { .cc-box { gap: var(--cc-unsupported); } }
.cc-box::after { content: "var(--cc-string)"; }
.cc-never { color: red; }
.cc-svg { fill: red; }
.cc-hidden { display: none; }
.cc-body { color: red; }
.cc-v\\:esc { color: red; }
@media (min-width: 99999px) { .cc-responsive { color: red; } }
`;

function Sheet() {
  return (
    <>
      <style>{CSS}</style>
      {/* A namespace has to come first in its sheet */}
      <style>
        {'@namespace svg url(http://www.w3.org/2000/svg);\nsvg|rect { fill: var(--cc-not-taken); }'}
      </style>
    </>
  );
}

function Screen() {
  useEffect(() => {
    document.body.classList.add('cc-body');
    return () => document.body.classList.remove('cc-body');
  }, []);
  return (
    <div id="cc-stage">
      <Sheet />
      <div id="cc-box" className="cc-box">
        <span id="cc-inner" className="cc-inner">
          inner
        </span>
      </div>
      <svg width="20" height="20" className="cc-svg">
        <rect width="20" height="20" className="cc-svg" />
      </svg>
      <div className="cc-hidden">hidden</div>
      <div className="cc-v:esc">escaped</div>
      <div className="cc-responsive">responsive</div>
      <div
        id="cc-inline"
        style={
          {
            rowGap: 'var(--cc-inline)',
            '--cc-via-inline': 'var(--cc-via-inline-target)',
          } as CSSProperties
        }
      >
        inline
      </div>
      {createPortal(<div className="cc-portal">portal</div>, document.body)}
    </div>
  );
}

export const Default = { render: () => <Screen /> };

// The same style sheet and none of the elements
export const Other = {
  render: () => (
    <div id="cc-stage">
      <Sheet />
    </div>
  ),
};

// A style sheet from another origin (the server that serves the flows, on its own port, which sends
// no CORS header): the page may not read its rules
export const Unreadable = {
  render: () => (
    <div id="cc-stage">
      <Sheet />
      <link rel="stylesheet" href="http://127.0.0.1:6020/28-tokenlint-cross.css" />
    </div>
  ),
};

// More custom properties than the catalog holds (Radix Themes has 1,243 of its own)
export const ManyTokens = {
  render: () => {
    let css = ':root {';
    for (let i = 0; i < 2000; i++) css += `--cc-many-${i}: ${i}px;`;
    css += '}';
    return (
      <div id="cc-stage">
        <style>{css}</style>
      </div>
    );
  },
};

function Elements({ count }: { count: number }) {
  useEffect(() => {
    const holder = document.createElement('div');
    holder.id = 'cc-many';
    const fragment = document.createDocumentFragment();
    for (let i = 0; i < count; i++) {
      const span = document.createElement('i');
      span.className = 'cc-many';
      fragment.append(span);
    }
    holder.append(fragment);
    document.body.append(holder);
    return () => holder.remove();
  }, [count]);
  return (
    <div id="cc-stage">
      <style>{'.cc-many { color: red; }'}</style>
    </div>
  );
}

// More elements than one check reads (100,000), and fewer
export const ManyElements = { render: () => <Elements count={100_500} /> };
export const Dense = { render: () => <Elements count={40_000} /> };

// ---- What a review of the check found ----

// A selector list over 2,000 characters, for classes that no element has
const LONG = Array.from({ length: 190 }, (_, i) => `.rv-long-${i}`).join(', ');

const READS = `
:root {
  --rv-b: 1px;
  --rv-sp\\.5: var(--rv-b);
  --rv-scope: 2px;
  --rv-scope-far: 3px;
  --rv-svgattr: red;
  --rv-page: 1cm;
  --rv-sup: 4px;
  --rv-if: true;
  --rv-long: 6px;
  --rv-case: 7px;
  --rv-unused: 5px;
}
.rv-esc { padding: var(--rv-sp\\.5); }
@scope (.rv-card) { :scope > .rv-title { color: var(--rv-scope); } }
@scope (.rv-nothing) { :scope > .rv-x { color: var(--rv-scope-far); } }
@page { margin: var(--rv-page); }
@supports (width: var(--rv-sup)) { .rv-card { outline-color: red; } }
.rv-if { width: if(style(--rv-if: true): 100%; else: 50%); }
${LONG} { outline-offset: var(--rv-long); }
.rv-case { outline-width: VAR(--rv-case); }
`;

export const ReviewReads = {
  render: () => (
    <div id="cc-stage">
      <style>{READS}</style>
      <div className="rv-esc">escaped</div>
      <div className="rv-card">
        <span className="rv-title">title</span>
      </div>
      <svg width="20" height="20">
        <rect width="20" height="20" fill="var(--rv-svgattr)" />
      </svg>
      <div className="rv-if">if</div>
      <div className="rv-case">case</div>
    </div>
  ),
};

const LOST = `
:root { --rv-m: 1px; --rv-m2: 2px; --rv-fn: 3px; --rv-gone: 4px; --rv-pg: 6px; }
@page { margin: var(--rv-pg); margin-top: 0; }
.rv-lost { margin: var(--rv-m); margin-top: 0; }
.rv-nowhere { margin: var(--rv-gone); margin-top: 0; }
.rv-fn { color: v\\61r(--rv-fn); }
`;

export const ReviewLost = {
  render: () => (
    <div id="cc-stage">
      <style>{LOST}</style>
      <div className="rv-lost">lost</div>
      <div className="rv-fn">escaped function</div>
      <div id="rv-inline" style={{ margin: 'var(--rv-m2)', marginTop: 0 }}>
        inline
      </div>
    </div>
  ),
};

function Hosts() {
  useEffect(() => {
    const stage = document.getElementById('cc-stage');
    const made: HTMLElement[] = [];
    for (const mode of ['open', 'open', 'closed'] as const) {
      const host = document.createElement('div');
      host.className = 'rv-host';
      const root = host.attachShadow({ mode });
      root.innerHTML = '<style>.rv-in { color: var(--rv-shadow); }</style><i class="rv-in">in</i>';
      stage?.append(host);
      made.push(host);
    }
    return () => made.forEach((host) => host.remove());
  }, []);
  return (
    <div id="cc-stage">
      <style>
        {':root { --rv-shadow: 1px; --rv-light: 2px; } .rv-light { color: var(--rv-light); }'}
      </style>
      <div className="rv-light">light</div>
    </div>
  );
}

export const ReviewShadow = { render: () => <Hosts /> };

// The flow holds this response back (page.route), then lets it go
export const ReviewPending = {
  render: () => (
    <div id="cc-stage">
      <style>
        {
          '@import url(/29-csscoverage-pending-import.css);\n:root { --rv-pending: 1px; --rv-imported: 2px; }'
        }
      </style>
      <link
        rel="stylesheet"
        crossOrigin="anonymous"
        href="http://127.0.0.1:6020/29-csscoverage-pending.css"
      />
      <div className="rv-pend">pending</div>
      <div className="rv-imp">imported</div>
      <link
        rel="alternate stylesheet"
        title="alt"
        href="http://127.0.0.1:6020/29-csscoverage-alt.css"
      />
      {/* `disabled` is an attribute of <link> that React's types do not have */}
      <link
        rel="stylesheet"
        {...{ disabled: true }}
        href="http://127.0.0.1:6020/29-csscoverage-alt.css"
      />
    </div>
  ),
};

// More levels of nested at-rules than the walk follows (12)
export const ReviewDeep = {
  render: () => {
    const depth = 14;
    const css = `${'@media (min-width: 1px) {'.repeat(depth)} .rv-deep { color: var(--rv-deep); } ${'}'.repeat(depth)}`;
    return (
      <div id="cc-stage">
        <style>{`:root { --rv-deep: 1px; } ${css}`}</style>
        <div className="rv-deep">deep</div>
      </div>
    );
  },
};

// More pairs of "this token reads that one" than the check keeps (200,000): 3,000 x 70 = 210,000
export const ManyEdges = {
  render: () => {
    let css = ':root {';
    for (let i = 0; i < 70; i++) css += `--rv-leaf-${i}: ${i}px;`;
    for (let i = 0; i < 3000; i++) {
      css += `--rv-alias-${i}: ${Array.from({ length: 70 }, (_, k) => `var(--rv-leaf-${k})`).join(' ')};`;
    }
    css += '}';
    return (
      <div id="cc-stage">
        <style>{css}</style>
        <div className="rv-edges">edges</div>
      </div>
    );
  },
};

// Few elements, no rule worth the name: only the `style` attributes take time
export const ReviewInline = {
  render: () => (
    <div id="cc-stage">
      <style>{':root { --rv-in: 1px; }'}</style>
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} style={{ outlineWidth: 'var(--rv-in)' }}>
          inline
        </div>
      ))}
    </div>
  ),
};
