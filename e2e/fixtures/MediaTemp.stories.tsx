// Fixture for the media emulation flows (feature `mediaEmulation`): one screen that asks about the
// user's preferences in every form the emulation has to read, with the answer worked out by hand for
// each. The real browser (Playwright's own `emulateMedia`) is the other oracle: the same elements must
// have the same computed style under it as under the emulation (e2e/flows/30-media-oracle.js).
//
// The browser the flows run has: light, no preference (motion), no forced colors. A value is what the
// element's property computes to. "dark" is the emulation (or the real preference) of
// `prefers-color-scheme: dark`, "reduce" of `prefers-reduced-motion: reduce`, "active" of
// `forced-colors: active`; "light", "no-pref" and "none" are the others.
//
//   md-s1   color             rgb(1,0,0) -> dark rgb(2,0,0)                 `@media (prefers-color-scheme: dark)`
//   md-s2   outline-width     2px with any scheme                           `(prefers-color-scheme)`, no value: always true
//   md-s3   background-color  light rgb(3,0,0), dark transparent            `not (prefers-color-scheme: dark)`
//   md-s4   color             rgb(4,1,0) -> dark rgb(4,0,0)                 `(prefers-color-scheme: dark) and (min-width: 100px)`
//   md-s5   color             light rgb(5,0,0), dark rgb(5,1,0)             `(prefers-color-scheme: light), print`
//   md-s6   color             rgb(6,1,0) -> dark rgb(6,0,0)                 inside `@layer`
//   md-s7   color             rgb(7,1,0) -> dark rgb(7,0,0)                 inside `@supports`
//   md-s8   color             rgb(8,1,0) -> dark rgb(8,0,0)                 `@media` nested in a style rule
//   md-s9   color             rgb(9,1,0) -> dark or reduce rgb(9,0,0)       `((prefers-color-scheme: dark) or (prefers-reduced-motion: reduce))`
//   md-s10  color             rgb(10,1,0) -> dark rgb(10,0,0)               `screen and (prefers-color-scheme: dark)`
//   md-s11  color             light rgb(11,0,0), dark rgb(11,1,0)           `not all and (prefers-color-scheme: dark)`
//   md-m1   opacity           1 -> reduce 0.5                               `(prefers-reduced-motion: reduce)`
//   md-m2   border-top-width  no-pref 2px, reduce 1px                       `(prefers-reduced-motion: no-preference)`
//   md-m3   color             rgb(12,1,0) -> reduce rgb(12,0,0)             `(prefers-reduced-motion)`, no value: true when reduced
//   md-f1   color             rgb(13,1,0) -> active rgb(13,0,0)             `(forced-colors: active)`; `forced-color-adjust: none` keeps the author's colors
//   md-f2   color             none rgb(14,0,0), active rgb(14,1,0)          `(forced-colors: none)`
//   md-f3   color             rgb(15,1,0) -> active rgb(15,0,0)             `(forced-colors)`, no value: true when active
//   md-sm   color             rgb(0,0,0) -> dark rgb(16,0,0)                the sheet's own media: `<style media="(prefers-color-scheme: dark)">`
//   md-lk   color             rgb(0,0,0) -> dark rgb(17,0,0)                `<link media="(prefers-color-scheme: dark)">` (a blob URL: same origin, read)
//   md-im   color             rgb(0,0,0) -> dark rgb(18,0,0)                `@import url(blob:) (prefers-color-scheme: dark)`
//   md-cross color            rgb(0,0,0) -> dark rgb(20,0,0)                a link from another origin (`media` dark): its media is rewritten, its rules are not read
//   md-radix  a Radix Themes class (`rt-PopperContent`, open): animation-duration 0.16s, and 0s when the user reduces motion
//             (the rule is Radix's own, `@media (prefers-reduced-motion: no-preference)`; read from the browser's own emulation)
//   md-ps   color             rgb(26,1,0); hovered rgb(26,2,0); hovered and dark rgb(26,3,0)   a `@media` nested in a `:hover` rule
//   md-cov  margin-left       0 -> dark 1px, from a token (`--md-cov`); `--md-dark-tok` is declared in the same query (what the
//                             catalogs show of it, and what the coverage check counts as used, are read by the flows)
//
// What the emulation does not reach (each is asserted to differ from the real preference, so that the
// list in the docs is run and not recalled; `data-gap` marks them):
//   md-ld      `light-dark()` and `color-scheme: light dark`: follow the browser (rgb(22,0,0) light, rgb(23,0,0) dark)
//   md-js      script that calls `matchMedia`: reads and listens to the browser
//   md-pic     `<picture><source media>`
//   md-shadow  a style sheet inside a shadow root
//   md-cross2  a rule inside the sheet from another origin (not readable): `(prefers-reduced-motion: reduce)` (dark and reduce: rgb(21,0,0) in the browser, not in the emulation)
//   md-plain   the colors that forced colors makes the browser use
//
// Stories: Default (all of the above), Other (nothing), Late (a style sheet that comes in when the flow asks),
// Many (5,000 queries), Limit (25,000: past the limit), Long (a query of over 2,000 characters),
// Deep (queries nested deeper than the walk follows), Mixed (a query with two features and one that is
// not emulated).
//
// Used by e2e/flows/30-media-*.js: copy this file into examples/radix-themes/src/screens/ before a run
// and delete it afterwards.

import { useEffect, useRef, useState } from 'react';

export default { title: 'Screens/MediaTemp' };

const CSS = `
#md-stage { color: rgb(0, 0, 0); }
.md-s1 { color: rgb(1, 0, 0); }
@media (prefers-color-scheme: dark) { .md-s1 { color: rgb(2, 0, 0); } }
.md-s2 { outline: 1px solid rgb(0, 0, 0); }
@media (prefers-color-scheme) { .md-s2 { outline-width: 2px; } }
@media not (prefers-color-scheme: dark) { .md-s3 { background-color: rgb(3, 0, 0); } }
.md-s4 { color: rgb(4, 1, 0); }
@media (prefers-color-scheme: dark) and (min-width: 100px) { .md-s4 { color: rgb(4, 0, 0); } }
.md-s5 { color: rgb(5, 1, 0); }
@media (prefers-color-scheme: light), print { .md-s5 { color: rgb(5, 0, 0); } }
@layer md { .md-s6 { color: rgb(6, 1, 0); } @media (prefers-color-scheme: dark) { .md-s6 { color: rgb(6, 0, 0); } } }
.md-s7 { color: rgb(7, 1, 0); }
@supports (display: grid) { @media (prefers-color-scheme: dark) { .md-s7 { color: rgb(7, 0, 0); } } }
.md-s8 { color: rgb(8, 1, 0); @media (prefers-color-scheme: dark) { color: rgb(8, 0, 0); } }
.md-s9 { color: rgb(9, 1, 0); }
@media ((prefers-color-scheme: dark) or (prefers-reduced-motion: reduce)) { .md-s9 { color: rgb(9, 0, 0); } }
.md-s10 { color: rgb(10, 1, 0); }
@media screen and (prefers-color-scheme: dark) { .md-s10 { color: rgb(10, 0, 0); } }
.md-s11 { color: rgb(11, 1, 0); }
@media not all and (prefers-color-scheme: dark) { .md-s11 { color: rgb(11, 0, 0); } }
.md-m1 { opacity: 1; }
@media (prefers-reduced-motion: reduce) { .md-m1 { opacity: 0.5; } }
.md-m2 { border: 1px solid rgb(0, 0, 0); }
@media (prefers-reduced-motion: no-preference) { .md-m2 { border-top-width: 2px; } }
.md-m3 { color: rgb(12, 1, 0); }
@media (prefers-reduced-motion) { .md-m3 { color: rgb(12, 0, 0); } }
.md-f1, .md-f2, .md-f3 { forced-color-adjust: none; }
.md-f1 { color: rgb(13, 1, 0); }
@media (forced-colors: active) { .md-f1 { color: rgb(13, 0, 0); outline: 3px solid rgb(13, 0, 1); } }
.md-f2 { color: rgb(14, 1, 0); }
@media (forced-colors: none) { .md-f2 { color: rgb(14, 0, 0); } }
.md-f3 { color: rgb(15, 1, 0); }
@media (forced-colors) { .md-f3 { color: rgb(15, 0, 0); } }
.md-ps { color: rgb(26, 1, 0); }
.md-ps:hover { color: rgb(26, 2, 0); @media (prefers-color-scheme: dark) { color: rgb(26, 3, 0); } }
:root { --md-cov: 1px; }
@media (prefers-color-scheme: dark) { :root { --md-dark-tok: #123456; } .md-cov { margin-left: var(--md-cov); } }
.md-ld { color-scheme: light dark; color: light-dark(rgb(22, 0, 0), rgb(23, 0, 0)); }
.md-plain { color: rgb(25, 0, 0); background-color: rgb(250, 250, 250); border: 1px solid rgb(5, 5, 5); }
`;

// 1x1 images that differ, for the picture
const GIF_A = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
const GIF_B = 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==';

const blobUrl = (css: string) => URL.createObjectURL(new Blob([css], { type: 'text/css' }));

function Hosts() {
  const host = useRef<HTMLDivElement>(null);
  const script = useRef<HTMLElement>(null);
  useEffect(() => {
    // A shadow root with a style sheet of its own that asks about the color scheme
    if (host.current && !host.current.shadowRoot) {
      const root = host.current.attachShadow({ mode: 'open' });
      root.innerHTML =
        '<style>span { color: rgb(24, 1, 0); } @media (prefers-color-scheme: dark) { span { color: rgb(24, 0, 0); } }</style><span>shadow</span>';
    }
    // Script that asks the browser
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const show = () => {
      if (script.current) script.current.dataset.scheme = query.matches ? 'dark' : 'light';
    };
    show();
    query.addEventListener('change', show);
    return () => query.removeEventListener('change', show);
  }, []);
  return (
    <>
      <div ref={host} className="md-shadow" data-gap="" />
      <i ref={script} className="md-js" data-gap="">
        script
      </i>
    </>
  );
}

export const Default = {
  render: function Render() {
    const [urls] = useState(() => ({
      link: blobUrl('.md-lk { color: rgb(17, 0, 0); }'),
      // The imported sheet has a query of its own: it is in a sheet that is switched off when the flow does that to its importer
      imported: blobUrl(
        '.md-im { color: rgb(18, 0, 0); } @media (prefers-color-scheme: dark) { .md-im2 { color: rgb(18, 9, 0); } }',
      ),
    }));
    return (
      <div id="md-stage">
        <style>{CSS}</style>
        <style media="(prefers-color-scheme: dark)">{'.md-sm { color: rgb(16, 0, 0); }'}</style>
        <style>{`@import url(${urls.imported}) (prefers-color-scheme: dark);`}</style>
        <link rel="stylesheet" media="(prefers-color-scheme: dark)" href={urls.link} />
        <link
          rel="stylesheet"
          media="(prefers-color-scheme: dark)"
          href="http://127.0.0.1:6020/30-media-cross.css"
        />
        {['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10', 's11'].map((name) => (
          <i key={name} className={`md-${name}`}>
            {name}
          </i>
        ))}
        {['m1', 'm2', 'm3', 'f1', 'f2', 'f3', 'sm', 'lk', 'im', 'cross', 'ps', 'cov'].map(
          (name) => (
            <i key={name} className={`md-${name}`}>
              {name}
            </i>
          ),
        )}
        <div className="rt-PopperContent md-radix" data-state="open">
          radix
        </div>
        <i className="md-cross2" data-gap="">
          cross2
        </i>
        <i className="md-ld" data-gap="">
          ld
        </i>
        <i className="md-plain" data-gap="">
          plain
        </i>
        <picture className="md-pic" data-gap="">
          <source media="(prefers-color-scheme: dark)" srcSet={GIF_B} />
          <img src={GIF_A} alt="" />
        </picture>
        <Hosts />
      </div>
    );
  },
};

export const Other = { render: () => <div id="md-stage">nothing</div> };

// A style sheet that comes in after the emulation is on: the flow calls `window.__mdAddLate()` when it wants it
export const Late = {
  render: function Render() {
    useEffect(() => {
      const hook = window as unknown as { __mdAddLate?: () => void };
      hook.__mdAddLate = () => {
        const style = document.createElement('style');
        style.id = 'md-late-sheet';
        style.textContent =
          '.md-late { color: rgb(27, 1, 0); } @media (prefers-color-scheme: dark) { .md-late { color: rgb(27, 0, 0); } } ' +
          '.md-late:hover { color: rgb(27, 2, 0); @media (prefers-color-scheme: dark) { color: rgb(27, 3, 0); } }';
        document.head.append(style);
      };
      return () => {
        delete hook.__mdAddLate;
        document.getElementById('md-late-sheet')?.remove();
      };
    }, []);
    return (
      <div id="md-stage">
        <i className="md-late">late</i>
      </div>
    );
  },
};

const many = (count: number) => {
  let css = '';
  for (let i = 0; i < count; i++) {
    css += `@media (prefers-color-scheme: dark) { .mm-${i} { color: rgb(1, 2, 3); } }\n`;
  }
  return css;
};

export const Many = {
  render: () => (
    <div id="md-stage">
      <style>{many(5000)}</style>
    </div>
  ),
};

// More than the emulation rewrites (20,000)
export const Limit = {
  render: () => (
    <div id="md-stage">
      <style>{many(25_000)}</style>
    </div>
  ),
};

// A query of over 2,000 characters that names a feature: it is not read
export const Long = {
  render: () => (
    <div id="md-stage">
      <style>
        {`@media (prefers-color-scheme: dark)${' and (min-width: 0px)'.repeat(120)} { .ml { color: rgb(1, 2, 3); } }
@media (prefers-color-scheme: dark) { .ml2 { color: rgb(1, 2, 3); } }`}
      </style>
      <i className="ml2">after</i>
    </div>
  ),
};

// Queries nested deeper than the walk follows (12 levels)
export const Deep = {
  render: () => (
    <div id="md-stage">
      <style>
        {`${'@media (prefers-color-scheme: dark) { '.repeat(14)}.md-deep { color: rgb(1, 2, 3); }${' }'.repeat(14)}
@media (prefers-color-scheme: dark) { .md-shallow { color: rgb(1, 2, 3); } }`}
      </style>
      <i className="md-deep">deep</i>
      <i className="md-shallow">shallow</i>
    </div>
  ),
};

// A query that names a feature that is emulated and one that is not
export const Mixed = {
  render: () => (
    <div id="md-stage">
      <style>
        {`.mx { color: rgb(1, 1, 1); }
@media (prefers-color-scheme: dark) and (prefers-reduced-motion: reduce) { .mx { color: rgb(2, 2, 2); } }
@media (prefers-reduced-motion: reduce) { .mx2 { color: rgb(3, 3, 3); } }
@media (prefers-color-scheme: banana) { .mx3 { color: rgb(4, 4, 4); } }`}
      </style>
      <i className="mx">mixed</i>
      <i className="mx2">reduce</i>
      <i className="mx3">banana</i>
    </div>
  ),
};
