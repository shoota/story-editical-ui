// Themes of every kind the theme matrix reads, and rules that look like themes and are not: an
// attribute value on <html> (`data-theme`), a class that a wrapper of the story holds (the way a
// design system's `Theme` does), a theme that changes nothing, rules that wait for the system's
// color scheme, and names that are not themes (`data-state`, a class that sets one property, a
// name inside `:not()` or after a combinator). The attribute themes color #tm-attr, the class
// themes color #tm-class, so each look can be told from the other. Used by
// e2e/flows/23-themes-radix.js, which copies this file into examples/radix-themes/src/screens/ and
// deletes it again.
import { useEffect } from 'react';

export default { title: 'Screens/ThemeTemp' };

const css = `
:root { --tm-a-bg: rgb(255, 255, 255); --tm-a-fg: rgb(20, 20, 20); --tm-a-edge: rgb(200, 0, 0); }
[data-theme="night"] { --tm-a-bg: rgb(10, 10, 40); --tm-a-fg: rgb(240, 240, 240); --tm-a-edge: rgb(1, 2, 3); color-scheme: dark; }
[data-theme="night"] .tm-extra { --tm-a-edge: rgb(4, 5, 6); }
[data-theme="same"] { --tm-spare-1: 1; --tm-spare-2: 2; --tm-spare-3: 3; }
.theme-paper { --tm-c-bg: rgb(240, 225, 190); --tm-c-fg: rgb(60, 40, 10); --tm-c-edge: rgb(120, 60, 0); }
.theme-ink, .theme-ink-alias { --tm-c-bg: rgb(5, 5, 5); --tm-c-fg: rgb(250, 250, 200); --tm-c-edge: rgb(0, 100, 200); }
[data-state="open"] { --tm-s1: 1; --tm-s2: 2; --tm-s3: 3; }
.theme-lonely { --tm-c-bg: rgb(1, 1, 1); }
.tm-card:not(.theme-hidden) { --tm-h1: 1; --tm-h2: 2; --tm-h3: 3; }
.tm-wrap .theme-nested { --tm-n1: 1; --tm-n2: 2; --tm-n3: 3; }
@media (prefers-color-scheme: dark) { :root { --tm-a-bg: rgb(0, 0, 0); --tm-a-fg: rgb(255, 255, 255); --tm-a-edge: rgb(255, 0, 255); } }
#tm-attr { background: var(--tm-a-bg); color: var(--tm-a-fg); border: 2px solid var(--tm-a-edge); padding: 8px; }
#tm-class { background: var(--tm-c-bg); color: var(--tm-c-fg); border: 2px solid var(--tm-c-edge); padding: 8px; margin-top: 8px; }
`;

export const Default = {
  render: () => {
    // The story's own code puts its own value back on the page after a moment
    useEffect(() => {
      document.documentElement.dataset.theme = 'light';
      const timer = setTimeout(() => {
        document.documentElement.dataset.theme = 'light';
      }, 1200);
      return () => clearTimeout(timer);
    }, []);
    return (
      <div className="tm-wrap theme-paper" id="tm-wrap">
        <style>{css}</style>
        <div id="tm-attr">Themed by an attribute</div>
        <div id="tm-class">Themed by a class</div>
      </div>
    );
  },
};
