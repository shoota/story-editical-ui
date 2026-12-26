// A design page built from Radix Themes: the nodes name stories of the design system. The
// `Callout.Root` node holds a `Callout.Text`, so it shows a component made of parts
export default {
  title: 'Screens/Welcome',
};

export const Default = {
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
                story: 'radix-heading--default',
                name: 'Heading',
                children: [{ id: 'n3', kind: 'text', text: 'Welcome back' }],
              },
              {
                id: 'n4',
                kind: 'component',
                story: 'radix-callout-root--default',
                name: 'Callout.Root',
                props: { color: 'indigo' },
                children: [
                  {
                    id: 'n5',
                    kind: 'component',
                    story: 'radix-callout-text--default',
                    name: 'Callout.Text',
                    children: [{ id: 'n6', kind: 'text', text: 'Your plan renews on the 1st.' }],
                  },
                ],
              },
              {
                id: 'n7',
                kind: 'component',
                story: 'radix-button--solid',
                name: 'Button',
                props: { variant: 'solid' },
                children: [{ id: 'n8', kind: 'text', text: 'Continue' }],
              },
              {
                id: 'n9',
                kind: 'component',
                story: 'radix-badge--default',
                name: 'Badge',
                props: { color: 'green' },
                children: [{ id: 'n10', kind: 'text', text: 'Active' }],
              },
            ],
          },
        ],
      },
    },
  },
};
