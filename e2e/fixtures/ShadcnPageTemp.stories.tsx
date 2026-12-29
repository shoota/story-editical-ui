// A design page for the shadcn/ui flow of embedStory and webComponents (e2e/flows/38-shadcn-embed-wc.js).
// Copied, with ShadcnChipTemp.stories.tsx, into examples/shadcn-ui/src/screens/ for the run and
// deleted after. Its nodes:
//
//   n2  an embed of the example's own `shadcn/Card` story (its render, with `size` as a prop)
//   n3  a custom element, the chip of ShadcnChipTemp, with a `label`
//   n4  a component node of `shadcn/Button` (the component, not the story's render)
export default { title: 'Screens/ShadcnPageTemp' };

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
                story: 'shadcn-card--default',
                embed: true,
                name: 'Project card',
                props: { size: 'sm' },
              },
              {
                id: 'n3',
                kind: 'component',
                story: 'screens-shadcnchiptemp--default',
                element: true,
                name: 'Chip',
                props: { label: 'Beta' },
              },
              {
                id: 'n4',
                kind: 'component',
                story: 'shadcn-button--default',
                name: 'Button',
                props: { variant: 'destructive', children: 'Delete' },
              },
            ],
          },
        ],
      },
    },
  },
};
