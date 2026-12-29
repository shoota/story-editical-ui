// A design page built from shadcn/ui components. Each node names a story of the design system; the
// layout classes are the page's own edits (`overrides`), which Tailwind CSS finds in this file.
// Edit it in the "Design page" section of the Story Editor panel, or by hand
export default {
  title: 'Screens/Sign in',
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
                story: 'shadcn-card--default',
                name: 'Card',
                children: [
                  {
                    id: 'n3',
                    kind: 'component',
                    story: 'shadcn-card-header--default',
                    name: 'CardHeader',
                    children: [
                      {
                        id: 'n4',
                        kind: 'component',
                        story: 'shadcn-card-title--default',
                        name: 'CardTitle',
                        children: [
                          {
                            id: 'n5',
                            kind: 'text',
                            text: 'Sign in to your account',
                          },
                        ],
                      },
                      {
                        id: 'n6',
                        kind: 'component',
                        story: 'shadcn-card-description--default',
                        name: 'CardDescription',
                        children: [
                          {
                            id: 'n7',
                            kind: 'text',
                            text: 'Enter your email and password to continue.',
                          },
                        ],
                      },
                    ],
                  },
                  {
                    id: 'n8',
                    kind: 'component',
                    story: 'shadcn-card-content--default',
                    name: 'CardContent',
                    children: [
                      {
                        id: 'n9',
                        kind: 'element',
                        tag: 'div',
                        name: 'Email field',
                        children: [
                          {
                            id: 'n10',
                            kind: 'component',
                            story: 'shadcn-label--default',
                            name: 'Label',
                            props: {
                              htmlFor: 'email',
                            },
                            children: [
                              {
                                id: 'n11',
                                kind: 'text',
                                text: 'Email',
                              },
                            ],
                          },
                          {
                            id: 'n12',
                            kind: 'component',
                            story: 'shadcn-input--default',
                            name: 'Input',
                            props: {
                              id: 'email',
                              type: 'email',
                              placeholder: 'you@example.com',
                            },
                          },
                        ],
                      },
                      {
                        id: 'n13',
                        kind: 'element',
                        tag: 'div',
                        name: 'Password field',
                        children: [
                          {
                            id: 'n14',
                            kind: 'component',
                            story: 'shadcn-label--default',
                            name: 'Label',
                            props: {
                              htmlFor: 'password',
                            },
                            children: [
                              {
                                id: 'n15',
                                kind: 'text',
                                text: 'Password',
                              },
                            ],
                          },
                          {
                            id: 'n16',
                            kind: 'component',
                            story: 'shadcn-input--default',
                            name: 'Input',
                            props: {
                              id: 'password',
                              type: 'password',
                            },
                          },
                        ],
                      },
                      {
                        id: 'n17',
                        kind: 'element',
                        tag: 'div',
                        name: 'Remember me',
                        children: [
                          {
                            id: 'n18',
                            kind: 'component',
                            story: 'shadcn-checkbox--default',
                            name: 'Checkbox',
                            props: {
                              id: 'remember',
                            },
                          },
                          {
                            id: 'n19',
                            kind: 'component',
                            story: 'shadcn-label--default',
                            name: 'Label',
                            props: {
                              htmlFor: 'remember',
                            },
                            children: [
                              {
                                id: 'n20',
                                kind: 'text',
                                text: 'Remember me',
                              },
                            ],
                          },
                        ],
                      },
                    ],
                  },
                  {
                    id: 'n21',
                    kind: 'component',
                    story: 'shadcn-card-footer--default',
                    name: 'CardFooter',
                    children: [
                      {
                        id: 'n22',
                        kind: 'component',
                        story: 'shadcn-button--default',
                        name: 'Button',
                        children: [
                          {
                            id: 'n23',
                            kind: 'text',
                            text: 'Sign in',
                          },
                        ],
                      },
                      {
                        id: 'n24',
                        kind: 'component',
                        story: 'shadcn-button--default',
                        name: 'Button',
                        props: {
                          variant: 'outline',
                        },
                        children: [
                          {
                            id: 'n25',
                            kind: 'text',
                            text: 'Create an account',
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
      overrides: [
        {
          selector: '[data-se-node="n1"]',
          tag: 'div',
          label: 'div "Page"',
          classes: {
            add: ['mx-auto', 'flex', 'w-full', 'max-w-sm', 'flex-col', 'py-8'],
          },
        },
        {
          selector: '[data-se-node="n8"]',
          tag: 'div',
          label: 'CardContent',
          classes: {
            add: ['flex', 'flex-col', 'gap-4'],
          },
        },
        {
          selector: '[data-se-node="n9"]',
          tag: 'div',
          label: 'div "Email field"',
          classes: {
            add: ['grid', 'gap-2'],
          },
        },
        {
          selector: '[data-se-node="n13"]',
          tag: 'div',
          label: 'div "Password field"',
          classes: {
            add: ['grid', 'gap-2'],
          },
        },
        {
          selector: '[data-se-node="n17"]',
          tag: 'div',
          label: 'div "Remember me"',
          classes: {
            add: ['flex', 'items-center', 'gap-2'],
          },
        },
        {
          selector: '[data-se-node="n21"]',
          tag: 'div',
          label: 'CardFooter',
          classes: {
            add: ['flex-col', 'gap-2'],
          },
        },
        {
          selector: '[data-se-node="n22"]',
          tag: 'button',
          label: 'Button',
          classes: {
            add: ['w-full'],
          },
        },
        {
          selector: '[data-se-node="n24"]',
          tag: 'button',
          label: 'Button',
          classes: {
            add: ['w-full'],
          },
        },
      ],
    },
  },
};
