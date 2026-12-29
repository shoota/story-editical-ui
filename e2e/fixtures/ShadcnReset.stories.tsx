import type { Meta, StoryObj } from '@storybook/react-vite';

// Copied into examples/shadcn-ui/src/screens/ for flow 35-shadcn-snapshot-reset and deleted after.
// Tailwind's reset makes a button, a field and a select take the color, font and letter spacing of
// what they are in, and takes the markers off every list; the arbitrary variant does the same for a
// `mark`. A copy of this page must keep all of that in a page that has none of those rules.
const meta = { title: 'Screens/ResetTemp', parameters: { layout: 'padded' } } satisfies Meta;
export default meta;

export const Default: StoryObj = {
  render: () => (
    <div className="w-96 space-y-3 text-sm tracking-widest text-red-700 [&_mark]:text-inherit">
      <p>
        Plain text with <mark>a marked part</mark> in it
      </p>
      <ul>
        <li>
          One
          <ul>
            <li>Nested</li>
            <li>Nested too</li>
          </ul>
        </li>
        <li>
          Two
          <ol>
            <li>Ordered in a list</li>
          </ol>
          <menu>
            <li>A menu in a list</li>
          </menu>
        </li>
      </ul>
      <ol>
        <li>
          First
          <ul>
            <li>Inside an ordered list</li>
          </ul>
        </li>
      </ol>
      <button className="border px-3 py-1">A button</button>
      <input className="border px-2" defaultValue="A field" />
      <select className="border">
        <option>An option</option>
      </select>
      <textarea className="border" defaultValue="Some text" />
    </div>
  ),
};
