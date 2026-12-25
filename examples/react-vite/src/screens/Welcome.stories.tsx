// A design page. The story has no component of its own: it renders the document in
// `parameters.storyEditor.design`, built from stories of the design system (a node names a story
// and the component and props come from it) and plain elements. Edit it in the "Design page"
// section of the Story Editor panel, or by hand.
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
                kind: 'element',
                tag: 'h2',
                children: [{ id: 'n3', kind: 'text', text: 'Welcome back' }],
              },
              {
                id: 'n4',
                kind: 'component',
                story: 'example-profilecard--default',
                name: 'ProfileCard',
                props: {
                  name: 'Jane Cooper',
                  role: 'Frontend Engineer',
                  bio: 'Maintains the design system and Storybook.',
                  tags: ['React', 'TypeScript', 'Storybook'],
                },
              },
              {
                id: 'n5',
                kind: 'component',
                story: 'example-button--primary',
                name: 'Button',
                props: { variant: 'primary' },
                children: [{ id: 'n6', kind: 'text', text: 'Continue' }],
              },
              {
                id: 'n7',
                kind: 'component',
                story: 'example-button--secondary',
                name: 'Button',
                props: { variant: 'secondary' },
                children: [{ id: 'n8', kind: 'text', text: 'Not now' }],
              },
            ],
          },
        ],
      },
    },
  },
};
