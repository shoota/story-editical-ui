// Responsive rules of every kind the viewports view reads: min and max widths in px and em, the
// range syntax, a layer and a `@supports` around a media query, a media query nested in a style
// rule, named and unnamed container queries, and conditions that are not width breakpoints
// (height, resolution, `calc()`, color scheme). Used by e2e/flows/22-viewports-radix.js, which
// copies this file into examples/radix-themes/src/screens/ and deletes it again.
export default { title: 'Screens/ResponsiveTemp' };

// More distinct at-rule heads than the collector keeps, none of them a width: the breakpoints that
// follow still have to be found
const filler = Array.from(
  { length: 5200 },
  (_, i) => `@supports (--rv-filler-${i}: 1) { .rv-filler { margin: ${i}px } }`,
).join('\n');

const css = `
${filler}
.rv-box { background: rgb(255, 0, 0); border: 0 solid rgb(0, 0, 0); padding: 4px; }
@media (min-width: 640px) { .rv-box { background: rgb(0, 128, 0); } }
@media (min-width: 40em) { .rv-box { outline: 0 solid rgb(0, 0, 0); } }
@media screen and (max-width: 900px) { .rv-box { border-width: 5px; } }
@layer rv { @media (width >= 1000px) { .rv-box { color: rgb(1, 2, 3); } } }
@supports (display: grid) { @media (min-width: 1111px) { .rv-box { margin-left: 3px; } } }
@media (400px < width < 500px) { .rv-box { margin-top: 7px; } }
@media (min-height: 7000px) { .rv-box { margin-top: 1px; } }
@media (min-width: calc(555px + 1px)) { .rv-box { margin-top: 2px; } }
@media (min-resolution: 2dppx) { .rv-box { margin-top: 3px; } }
@media (prefers-color-scheme: dark) { .rv-box { margin-top: 4px; } }
.rv-wrap { container-type: inline-size; container-name: rvw; }
@container rvw (min-width: 300px) { .rv-inner { background: rgb(0, 0, 255); } }
@container (width > 200px) { .rv-inner { padding-top: 9px; } }
.rv-nest { @media (min-width: 777px) { color: rgb(9, 9, 9); } }
@media (max-width: 800.5px) { .rv-box { margin-bottom: 2px; } }
@media (min-width: 850.2px) { .rv-box { padding-bottom: 11px; } }
`;

export const Default = {
  // One arg, so a value changed in Controls can be told from an edit of the markup
  args: { label: 'Nested' },
  argTypes: { label: { control: 'text' } },
  render: ({ label }: { label: string }) => (
    <div>
      <style>{css}</style>
      <div className="rv-box" id="rv-box">
        Responsive box
      </div>
      <div className="rv-wrap">
        <div className="rv-inner" id="rv-inner">
          Inner
        </div>
      </div>
      <p className="rv-nest">{label}</p>
    </div>
  ),
};
