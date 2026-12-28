// Design pages for the webComponents flows, built on the stories next to it (WcCardTemp,
// WcBadgeTemp, WcLateTemp, WcSlowTemp, WcNeverTemp, WcPlainTagTemp, WcReservedTemp). Used by
// e2e/flows/32-wc-*.js, which copy these files into examples/radix-themes/src/screens/ (or
// examples/react-vite/src/screens/) for the run and delete them again.
//
//   Host      a div with a card (a custom element) that holds a span in its `header` slot, a text
//             in its default slot and a badge (a custom element, given as a component node with a
//             `slot` prop) in its `footer` slot, and a paragraph after it
//   Mismatch  nodes whose marker and story do not agree: a custom element's story used as a
//             component, a component's story marked as a custom element, a plain tag's story, one of
//             the reserved names
//   Late      a custom element that is defined 700 ms after its story loads, and one that never is
//   LateOnly  the late element alone (a page is shown when all the stories it uses have loaded, so
//             next to the one that never is it would wait for that one)
//   Slow      a custom element that is defined 6 s after its module loads, later than a page waits
//   Plain     a component that is not a custom element (a Radix button, with a span in it) next to
//             a card that holds an embedded story and a span
export default { title: 'Screens/WcPage' };

const card = 'screens-wccard--default';
const badge = 'screens-wcbadge--default';

export const Host = {
  parameters: {
    storyEditor: {
      design: {
        version: 1,
        nodes: [
          {
            id: 'n1',
            kind: 'element',
            tag: 'div',
            name: 'Page',
            children: [
              {
                id: 'n2',
                kind: 'component',
                story: card,
                element: true,
                name: 'Card',
                props: { heading: 'Hello', items: [1, 2, 3] },
                children: [
                  {
                    id: 'n3',
                    kind: 'element',
                    tag: 'span',
                    attrs: { slot: 'header' },
                    children: [{ id: 'n4', kind: 'text', text: 'Head' }],
                  },
                  { id: 'n5', kind: 'text', text: 'Body text' },
                  {
                    id: 'n6',
                    kind: 'component',
                    story: badge,
                    element: true,
                    name: 'Badge',
                    props: { tone: 'info', slot: 'footer' },
                    children: [{ id: 'n7', kind: 'text', text: 'New' }],
                  },
                ],
              },
              {
                id: 'n8',
                kind: 'element',
                tag: 'p',
                children: [{ id: 'n9', kind: 'text', text: 'after' }],
              },
            ],
          },
        ],
      },
    },
  },
};

export const Mismatch = {
  parameters: {
    storyEditor: {
      design: {
        version: 1,
        nodes: [
          { id: 'n1', kind: 'component', story: card, name: 'Card without the marker' },
          {
            id: 'n2',
            kind: 'component',
            story: 'radix-button--solid',
            element: true,
            name: 'Button marked as an element',
          },
          {
            id: 'n3',
            kind: 'component',
            story: 'screens-wcplaintag--default',
            element: true,
            name: 'Plain tag',
          },
          {
            id: 'n4',
            kind: 'component',
            story: 'screens-wcreserved--default',
            element: true,
            name: 'Reserved name',
          },
          {
            id: 'n5',
            kind: 'element',
            tag: 'p',
            children: [{ id: 'n6', kind: 'text', text: 'still here' }],
          },
        ],
      },
    },
  },
};

export const Late = {
  parameters: {
    storyEditor: {
      design: {
        version: 1,
        nodes: [
          {
            id: 'n1',
            kind: 'component',
            story: 'screens-wclate--default',
            element: true,
            name: 'Late',
            props: { items: [1, 2] },
          },
          {
            id: 'n2',
            kind: 'component',
            story: 'screens-wcnever--default',
            element: true,
            name: 'Never',
            props: { items: [3] },
          },
          {
            id: 'n3',
            kind: 'element',
            tag: 'p',
            children: [{ id: 'n4', kind: 'text', text: 'after' }],
          },
        ],
      },
    },
  },
};

export const Slow = {
  parameters: {
    storyEditor: {
      design: {
        version: 1,
        nodes: [
          {
            id: 'n1',
            kind: 'component',
            story: 'screens-wcslow--default',
            element: true,
            name: 'Slow',
            props: { items: [7, 8] },
          },
          {
            id: 'n2',
            kind: 'element',
            tag: 'p',
            children: [{ id: 'n3', kind: 'text', text: 'after' }],
          },
        ],
      },
    },
  },
};

export const Plain = {
  parameters: {
    storyEditor: {
      design: {
        version: 1,
        nodes: [
          {
            id: 'n1',
            kind: 'component',
            story: 'radix-button--solid',
            name: 'Button',
            children: [{ id: 'n3', kind: 'element', tag: 'span', name: 'In button' }],
          },
          {
            id: 'n2',
            kind: 'component',
            story: card,
            element: true,
            name: 'Card',
            props: { heading: 'x' },
            children: [
              {
                id: 'n5',
                kind: 'component',
                story: 'radix-button--solid',
                embed: true,
                name: 'Embedded',
              },
              { id: 'n6', kind: 'element', tag: 'span', name: 'In card' },
            ],
          },
        ],
      },
    },
  },
};

export const LateOnly = {
  parameters: {
    storyEditor: {
      design: {
        version: 1,
        nodes: [
          {
            id: 'n1',
            kind: 'component',
            story: 'screens-wclate--default',
            element: true,
            name: 'Late',
            props: { items: [5] },
          },
        ],
      },
    },
  },
};
