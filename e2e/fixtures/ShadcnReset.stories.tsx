import type { Meta, StoryObj } from '@storybook/react-vite';
import { createElement } from 'react';

// Copied into examples/shadcn-ui/src/screens/ for flow 35-shadcn-snapshot-reset and deleted after.
// Tailwind's reset makes a button, a field and a select take the color, font and letter spacing of
// what they are in, and takes the markers off every list; the arbitrary variant does the same for a
// `mark`. A copy of this page must keep all of that in a page that has none of those rules.
// A page whose rules make the tags that have rules of their own in the browser take what they are in:
// a text indent, a white space, a direction, an alignment and a line height that the tag would
// otherwise not have
const contrived = [
  'indent-4 whitespace-pre-wrap text-right leading-[33px] [direction:rtl] border-collapse [text-underline-offset:3px]',
  '[&_table]:[text-indent:inherit] [&_table]:[border-collapse:inherit]',
  // (a select's own rules give it `white-space: pre`, and an `inherit` there is not read from the select)
  '[&_optgroup]:[white-space:pre]',
  '[&_dialog]:[color:inherit]',
  '[&_bdi]:[direction:inherit]',
  '[&_marquee]:[text-align:inherit]',
  '[&_rt]:[line-height:inherit] [&_rt]:[text-align:inherit]',
  '[&_ruby]:[text-indent:inherit]',
  '[&_dir]:[list-style:none]',
  '[&_math]:[letter-spacing:inherit] [&_math]:[line-height:inherit] [&_math]:[text-indent:inherit] [&_math]:[direction:inherit]',
  '[&_svg_*]:[text-underline-offset:inherit]',
].join(' ');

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
      <div className={contrived}>
        <table>
          <tbody>
            <tr>
              <td>A cell</td>
            </tr>
          </tbody>
        </table>
        <select>
          <optgroup label="Group">
            <option>In a group</option>
          </optgroup>
        </select>
        <dialog open>A dialog</dialog>
        <bdi>Isolated</bdi>
        {createElement('marquee', null, 'A marquee')}
        {createElement(
          'math',
          null,
          createElement('mi', null, 'x'),
          createElement('mo', null, '+'),
          createElement('mn', null, '1'),
        )}
        <ruby>
          base<rt>top</rt>
        </ruby>
        <svg width="20" height="12" aria-hidden="true">
          <text y="10">x</text>
        </svg>
        <ul>
          <li>
            Item
            {createElement('dir', null, createElement('li', null, 'In a dir'))}
          </li>
        </ul>
      </div>
      {createElement(
        'math',
        { display: 'block' },
        createElement(
          'mfrac',
          null,
          createElement('mi', null, 'a'),
          createElement('mn', null, '2'),
        ),
        createElement('msup', null, createElement('mi', null, 'x'), createElement('mn', null, '2')),
      )}
      <div className="outline-0">No outline</div>
      <div className="columns-2 [column-rule:0_solid_red]">
        <p>Two</p>
        <p>columns</p>
      </div>
      <table className="border-collapse">
        <tbody>
          <tr>
            <td className="border border-solid border-red-700 px-2">Left</td>
            <td className="border border-hidden px-2">Hidden</td>
          </tr>
        </tbody>
      </table>
    </div>
  ),
};
