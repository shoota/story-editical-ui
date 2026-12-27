// A screen that writes its values in every way token lint has to tell apart. Each rule below is
// worth a fixed amount to the count (the numbers are derived from this file, not read off a run):
//
//   tokens declared in :root     green rgb(18,171,52)  space 13px  space-b 0.8125rem (= 13px)  gap 7px
//                                radius calc(3px * 3) (= 9px)  shadow  font  fast 0.234s  red
//                                (nine tokens that count) and mix / em (two that depend on the
//                                element they are used on, so they are left out)
//   .tl-a  color #12AB34 and padding 13px           two written-out values that equal a token
//   .tl-b  var() in a color and in a margin         two declarations that use a token
//   .tl-c  border-radius 9px, font-family Zilla     the radius equals a calc() token; the font list is spelled differently
//   .tl-d  box-shadow, transition 234ms             a shadow and a duration, both equal to a token
//   .tl-e  padding 7px 21px                         one declaration, two values: 7px equals a token, 21px does not
//   .tl-f  margin 0 auto, transparent, ...          values that are never counted (nothing is added)
//   .tl-g  padding 1em, margin-left 50%, calc()     em, % and calc() are not compared (nothing is added)
//   .tl-h  color red                                a named color is a written-out value
//   .tl-i  in an @media that is off                 not read
//   .tl-j  in an @media that is on                  read
//   .tl-k  in an @container                         "could not be judged"
//   .tl-l  in an @supports that is on               read
//   .tl-m  in an @supports that is off              not read
//   .tl-n  in an @layer                             read
//   .tl-nomatch  matches nothing                    not read
//   .tl-o:hover    a rule for a state              read, as the element it is about
//   .tl-p::before  a rule for a pseudo-element     read, as the element it is about
//   .tl-q  rules nested with &                      `& .tl-q-in` and `&:hover` are read; the outer rule has a custom property only
//   .tl-r  a custom property and margin-top 3.3px   the custom property is not a value
//   .tl-s  in a <style media> that is off           not read (the media of the sheet, not of a rule)
//   .tl-t  in a <style media> that is on            read
//   svg|rect  a namespaced selector                 "could not be judged": a query cannot ask for a namespace prefix
//   inline styles: s1 (color, margin 3.3px), s2 (var()), an SVG rect (fill), and a second one whose fill is a
//                  paint server (`url(#tl-grad)`: not a color, so not a value that a token could have; nothing is added)
//
// The story `Review` is the plain screen plus the forms of CSS that a first version read wrongly (the
// numbers are in e2e/flows/28-tokenlint-forms.js, derived from the comments there). `Unreadable` has a
// style sheet that the page may not read, `ManyTokens` more custom properties than the catalog holds.
//
// The story `Slow` is a page that takes long to read, for the time limit. `Inline3000` and `Inline3001`
// are 3,000 and 3,001 elements with a `style` attribute, the number that one check reads and one more.
// `Scoped` has its token on the story's own wrapper and not on the root, as Radix Themes does.
//
// The same screen without any style (story `Plain`) is the baseline: what the page's own style
// sheets (Radix Themes) add is the same in both, so the difference is what this file adds.
//
// Used by e2e/flows/28-tokenlint-*.js: copy this file into examples/radix-themes/src/screens/
// before a run and delete it afterwards.

import type { ReactNode } from 'react';

export default { title: 'Screens/TokenLintTemp' };

const CSS = `
:root {
  --tl-green: #12ab34;
  --tl-space: 13px;
  --tl-space-b: 0.8125rem;
  --tl-gap: 0.4375rem;
  --tl-radius: calc(3px * 3);
  --tl-shadow: 0 1px 3px rgba(1, 2, 3, 0.4);
  --tl-font: "Zilla", serif;
  --tl-fast: 0.234s;
  --tl-red: red;
  --tl-mix: color-mix(in srgb, currentcolor 50%, white);
  --tl-em: calc(1em + 2px);
}
.tl-a { color: #12AB34; padding: 13px; }
.tl-b { background-color: var(--tl-green); margin: var(--tl-space) 0; }
.tl-c { border-radius: 9px; font-family: Zilla, serif; }
.tl-d { box-shadow: 0 1px 3px rgba(1, 2, 3, .4); transition: color 234ms; }
.tl-e { padding: 7px 21px; }
.tl-f { margin: 0 auto; width: 100px; color: transparent; border-color: currentcolor; line-height: 1.5; background-color: inherit; }
.tl-g { padding: 1em; margin-left: 50%; border-top-width: calc(1px + 2px); }
.tl-h { color: red; }
@media (max-width: 1px) { .tl-i { color: #12ab34; } }
@media (min-width: 1px) { .tl-j { padding: 13px; } }
@container (min-width: 1px) { .tl-k { padding: 13px; } }
@supports (display: grid) { .tl-l { padding: 13px; } }
@supports (not (display: grid)) { .tl-m { padding: 13px; } }
@layer base { .tl-n { padding: 13px; } }
.tl-nomatch { padding: 13px; }
.tl-o:hover { padding: 13px; }
.tl-p::before { content: ''; color: #12ab34; }
.tl-q {
  --tl-own: 13px;
  & .tl-q-in { padding: 13px; }
  &:hover { color: #12ab34; }
}
.tl-r { --tl-custom: 13px; margin-top: 3.3px; }
`;

const classes = 'abcdefghijklmnopqrst'.split('');

function Screen({ styled, extra }: { styled: boolean; extra?: ReactNode }) {
  return (
    <div id="tl-stage">
      {styled && <style>{CSS}</style>}
      {styled && (
        <style>
          {'@namespace svg url(http://www.w3.org/2000/svg);\nsvg|rect { fill: #12ab34; }'}
        </style>
      )}
      {styled && <style media="(max-width: 1px)">{'.tl-s { padding: 13px; }'}</style>}
      {styled && <style media="(min-width: 1px)">{'.tl-t { padding: 13px; }'}</style>}
      {classes.map((letter) => (
        <div key={letter} id={`tl-${letter}`} className={`tl-${letter}`}>
          {letter === 'q' ? <span id="tl-q-in" className="tl-q-in" /> : `tl-${letter}`}
        </div>
      ))}
      <div id="tl-s1" style={styled ? { color: '#12AB34', margin: '3.3px' } : undefined}>
        inline raw
      </div>
      <div id="tl-s2" style={styled ? { padding: 'var(--tl-space)' } : undefined}>
        inline token
      </div>
      <svg width="20" height="20">
        <rect id="tl-s3" width="20" height="20" style={styled ? { fill: '#12ab34' } : undefined} />
        <rect
          id="tl-s4"
          width="20"
          height="20"
          style={styled ? { fill: 'url(#tl-grad)' } : undefined}
        />
      </svg>
      {extra}
    </div>
  );
}

export const Default = { render: () => <Screen styled /> };
export const Plain = { render: () => <Screen styled={false} /> };

// A page that is slow to read: a few thousand elements and tens of thousands of rules whose
// selectors have to be tried against all of them. The check stops at its time limit and says so
function Stress() {
  const rules = [];
  for (let i = 0; i < 30000; i++) {
    rules.push(`div:has(> span + i):has(> b ~ u):not(.st-${i}) { padding: 13px; }`);
  }
  // One rule that matches, and is read before the limit
  rules.unshift('#tl-stress { padding: 13px; }');
  return (
    <div id="tl-stress">
      <style>{rules.join('\n')}</style>
      {Array.from({ length: 3000 }, (_, i) => (
        <div key={i}>
          <span />
          <i />
        </div>
      ))}
    </div>
  );
}

export const Slow = { render: () => <Stress /> };

// Elements with a `style` attribute: 3,000 are what one check reads, a 3,001st is not read and the
// check says that it stopped at its limit
function Styled({ count }: { count: number }) {
  return (
    <div id="tl-many">
      {Array.from({ length: count }, (_, i) => (
        <i key={i} style={{ padding: 13 }} />
      ))}
    </div>
  );
}

export const Inline3000 = { render: () => <Styled count={3000} /> };
export const Inline3001 = { render: () => <Styled count={3001} /> };

// A token that is declared on the story's wrapper and not on :root (a design system that wraps its
// stories in a theme element does this): reading tokens at the root would not find it
function Scoped() {
  return (
    <div id="tl-scoped" className="tl-scope">
      <style>{'.tl-scope { --tl-scoped: 17px; } .tl-scoped-user { padding: 17px; }'}</style>
      <div className="tl-scoped-user" />
    </div>
  );
}

export const ScopedToken = { render: () => <Scoped /> };

// ---- Forms of CSS that the first version read wrongly ---------------------------------------------------
//
// A shadow of seven layers is longer than the 200 characters that the token catalog keeps of a value.
const LONG_SHADOW = [1, 2, 4, 8, 16, 32, 64]
  .map((n) => `0 ${n}px ${n}px rgba(0, 0, 0, 0.11)`)
  .join(', ');

const REVIEW_CSS = `
:root {
  --tl-space: 13px;
  --tl-green: #12ab34;
  --tl-shadow-plain: 0 2px 5px;
  --tl-shadow-black: 0 2px 5px #000;
  --tl-long-shadow: ${LONG_SHADOW};
}
.tl-u { .tl-u-in { margin-top: 3.3px; } padding: 13px; }
.tl-v { @media (min-width: 1px) { padding: 13px; } }
.tl-w { @media (max-width: 1px) { padding: 13px; } }
.tl-x:hover { .tl-x-in { padding: 13px; } }
.tl-y { &:hover { .tl-y-in { color: #12ab34; } } }
@media (max-width: 1px) { @container (min-width: 1px) { .tl-z { padding: 13px; } } }
${'.tl-u'.repeat(450)} { padding: 13px; }
.tl-ab { box-shadow: 0 2px 5px; }
.tl-ac { box-shadow: 0 2px 5px #000; }
.tl-ad { box-shadow: ${LONG_SHADOW}; }
`;

function ReviewBlock() {
  return (
    <>
      <style>{REVIEW_CSS}</style>
      <div className="tl-u">
        <span className="tl-u-in" />
      </div>
      <div className="tl-v" />
      <div className="tl-w" />
      <div className="tl-x">
        <span className="tl-x-in" />
      </div>
      <div className="tl-y">
        <span className="tl-y-in" />
      </div>
      <div className="tl-z" />
      <div className="tl-ab" />
      <div className="tl-ac" />
      <div className="tl-ad" />
    </>
  );
}

export const Review = { render: () => <Screen styled={false} extra={<ReviewBlock />} /> };

// A style sheet from another origin (the server that serves the flows, on its own port, which sends
// no CORS header): the page may not read its rules
export const Unreadable = {
  render: () => (
    <Screen
      styled={false}
      extra={
        <>
          <link rel="stylesheet" href="http://127.0.0.1:6020/28-tokenlint-cross.css" />
          <div className="tl-cross" />
        </>
      }
    />
  ),
};

// With the page's own tokens (Radix Themes has about a thousand) more than the catalog holds
export const ManyTokens = {
  render: () => (
    <Screen
      styled={false}
      extra={
        <style>
          {`:root { ${Array.from({ length: 2100 }, (_, i) => `--tl-m${i}: ${i + 1}px;`).join(' ')} }`}
        </style>
      }
    />
  ),
};
