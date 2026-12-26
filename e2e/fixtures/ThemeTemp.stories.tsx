// Themes of every kind the theme matrix reads, and rules that look like themes and are not: an
// attribute value on <html> (`data-theme`), a class that a wrapper of the story holds (the way a
// design system's `Theme` does), a class written for <body>, a holder that comes in late, a theme
// that changes nothing and whose attribute the page holds on a wrapper, not on <html>, rules that wait for the system's color scheme, and names that are not
// themes (`data-state`, a class that sets one property, a class that does not name a look, a name
// inside `:not()` or `:is()`, after a combinator or a tag, with a pseudo-class or in a compound).
// The attribute themes color #tm-attr, the class themes color #tm-class and #tm-late, the one for
// <body> colors #tm-body, so each look can be told from the others. Used by
// e2e/flows/23-themes-radix.js and 23-themes-late.js, which copy this file into
// examples/radix-themes/src/screens/ and delete it again.
import { useEffect, useState } from 'react';

export default { title: 'Screens/ThemeTemp' };

const css = `
:root { --tm-a-bg: rgb(255, 255, 255); --tm-a-fg: rgb(20, 20, 20); --tm-a-edge: rgb(200, 0, 0); }
html[data-theme="night"] { --tm-a-bg: rgb(10, 10, 40); --tm-a-fg: rgb(240, 240, 240); --tm-a-edge: rgb(1, 2, 3); color-scheme: dark; }
[data-theme="night"] .tm-extra { --tm-a-edge: rgb(4, 5, 6); }
:root[data-color-mode="same"] { --tm-spare-1: 1; --tm-spare-2: 2; --tm-spare-3: 3; }
.theme-paper { --tm-c-bg: rgb(240, 225, 190); --tm-c-fg: rgb(60, 40, 10); --tm-c-edge: rgb(120, 60, 0); }
.theme-ink, .theme-ink-alias { --tm-c-bg: rgb(5, 5, 5); --tm-c-fg: rgb(250, 250, 200); --tm-c-edge: rgb(0, 100, 200); }
body.theme-body { --tm-b-bg: rgb(11, 22, 33); --tm-b-fg: rgb(250, 250, 250); --tm-b-edge: rgb(44, 55, 66); }
[data-state="open"] { --tm-s1: 1; --tm-s2: 2; --tm-s3: 3; }
.theme-lonely { --tm-c-bg: rgb(1, 1, 1); }
.tm-card:not(.theme-hidden) { --tm-h1: 1; --tm-h2: 2; --tm-h3: 3; }
.tm-wrap .theme-nested { --tm-n1: 1; --tm-n2: 2; --tm-n3: 3; }
.theme-hover:hover { --tm-d1: 1; --tm-d2: 2; --tm-d3: 3; }
.theme-compound.extra { --tm-d1: 1; --tm-d2: 2; --tm-d3: 3; }
div.theme-tag { --tm-d1: 1; --tm-d2: 2; --tm-d3: 3; }
:is(.theme-is) { --tm-d1: 1; --tm-d2: 2; --tm-d3: 3; }
.card-surface { --tm-d1: 1; --tm-d2: 2; --tm-d3: 3; }
@media (prefers-color-scheme: dark) { :root { --tm-a-bg: rgb(0, 0, 0); --tm-a-fg: rgb(255, 255, 255); --tm-a-edge: rgb(255, 0, 255); } }
@media (prefers-color-scheme: dark) { .theme-media { --tm-d1: 1; --tm-d2: 2; --tm-d3: 3; } }
#tm-attr, #tm-portal { background: var(--tm-a-bg); color: var(--tm-a-fg); border: 2px solid var(--tm-a-edge); padding: 8px; }
#tm-class, #tm-late { background: var(--tm-c-bg); color: var(--tm-c-fg); border: 2px solid var(--tm-c-edge); padding: 8px; margin-top: 8px; }
#tm-body { background: var(--tm-b-bg, rgb(255, 255, 255)); color: var(--tm-b-fg, rgb(20, 20, 20)); border: 2px solid var(--tm-b-edge, rgb(200, 200, 200)); padding: 8px; margin-top: 8px; }
`;

function Screen() {
  // A holder of the class family that comes in after the first render
  const [late, setLate] = useState(false);
  // The story's own code puts its own value back after a moment
  useEffect(() => {
    document.documentElement.dataset.theme = 'light';
    const again = setTimeout(() => {
      document.documentElement.dataset.theme = 'light';
    }, 1200);
    const arrive = setTimeout(() => setLate(true), 1500);
    return () => {
      clearTimeout(again);
      clearTimeout(arrive);
    };
  }, []);
  return (
    <>
      <div className="tm-wrap theme-paper" data-color-mode="plain" id="tm-wrap">
        <style>{css}</style>
        <div id="tm-attr">Themed by an attribute</div>
        <div id="tm-class">Themed by a class</div>
      </div>
      <div id="tm-body">Themed by a class on body</div>
      {late && (
        <div className="theme-paper" id="tm-late-wrap">
          <div id="tm-late">Comes in late</div>
        </div>
      )}
    </>
  );
}

export const Default = { render: () => <Screen /> };
