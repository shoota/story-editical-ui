// A settings page: an `Alert`, switches, a `Separator`, a `Progress` bar and a footer with two buttons
export default {
  title: 'Screens/Settings',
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
                story: 'shadcn-alert--default',
                name: 'Alert',
                children: [
                  {
                    id: 'n3',
                    kind: 'component',
                    story: 'shadcn-alert-title--default',
                    name: 'AlertTitle',
                    children: [
                      {
                        id: 'n4',
                        kind: 'text',
                        text: 'Heads up',
                      },
                    ],
                  },
                  {
                    id: 'n5',
                    kind: 'component',
                    story: 'shadcn-alert-description--default',
                    name: 'AlertDescription',
                    children: [
                      {
                        id: 'n6',
                        kind: 'text',
                        text: 'Changes apply to every project in this workspace.',
                      },
                    ],
                  },
                ],
              },
              {
                id: 'n7',
                kind: 'component',
                story: 'shadcn-card--default',
                name: 'Card',
                children: [
                  {
                    id: 'n8',
                    kind: 'component',
                    story: 'shadcn-card-header--default',
                    name: 'CardHeader',
                    children: [
                      {
                        id: 'n9',
                        kind: 'component',
                        story: 'shadcn-card-title--default',
                        name: 'CardTitle',
                        children: [
                          {
                            id: 'n10',
                            kind: 'text',
                            text: 'Notifications',
                          },
                        ],
                      },
                      {
                        id: 'n11',
                        kind: 'component',
                        story: 'shadcn-card-description--default',
                        name: 'CardDescription',
                        children: [
                          {
                            id: 'n12',
                            kind: 'text',
                            text: 'Choose what you hear about.',
                          },
                        ],
                      },
                    ],
                  },
                  {
                    id: 'n13',
                    kind: 'component',
                    story: 'shadcn-card-content--default',
                    name: 'CardContent',
                    children: [
                      {
                        id: 'n14',
                        kind: 'element',
                        tag: 'div',
                        name: 'Email digest',
                        children: [
                          {
                            id: 'n15',
                            kind: 'component',
                            story: 'shadcn-label--default',
                            name: 'Label',
                            props: {
                              htmlFor: 'digest',
                            },
                            children: [
                              {
                                id: 'n16',
                                kind: 'text',
                                text: 'Email digest',
                              },
                            ],
                          },
                          {
                            id: 'n17',
                            kind: 'component',
                            story: 'shadcn-switch--default',
                            name: 'Switch',
                            props: {
                              id: 'digest',
                              defaultChecked: true,
                            },
                          },
                        ],
                      },
                      {
                        id: 'n18',
                        kind: 'element',
                        tag: 'div',
                        name: 'Product updates',
                        children: [
                          {
                            id: 'n19',
                            kind: 'component',
                            story: 'shadcn-label--default',
                            name: 'Label',
                            props: {
                              htmlFor: 'updates',
                            },
                            children: [
                              {
                                id: 'n20',
                                kind: 'text',
                                text: 'Product updates',
                              },
                            ],
                          },
                          {
                            id: 'n21',
                            kind: 'component',
                            story: 'shadcn-switch--default',
                            name: 'Switch',
                            props: {
                              id: 'updates',
                              defaultChecked: false,
                            },
                          },
                        ],
                      },
                      {
                        id: 'n22',
                        kind: 'component',
                        story: 'shadcn-separator--default',
                        name: 'Separator',
                      },
                      {
                        id: 'n23',
                        kind: 'element',
                        tag: 'div',
                        name: 'Storage',
                        children: [
                          {
                            id: 'n24',
                            kind: 'component',
                            story: 'shadcn-label--default',
                            name: 'Label',
                            props: {
                              htmlFor: 'storage',
                            },
                            children: [
                              {
                                id: 'n25',
                                kind: 'text',
                                text: 'Storage used',
                              },
                            ],
                          },
                          {
                            id: 'n26',
                            kind: 'component',
                            story: 'shadcn-progress--default',
                            name: 'Progress',
                            props: {
                              value: 64,
                            },
                          },
                          {
                            id: 'n27',
                            kind: 'element',
                            tag: 'p',
                            name: 'Usage',
                            children: [
                              {
                                id: 'n28',
                                kind: 'text',
                                text: '6.4 GB of 10 GB',
                              },
                            ],
                          },
                        ],
                      },
                    ],
                  },
                  {
                    id: 'n29',
                    kind: 'component',
                    story: 'shadcn-card-footer--default',
                    name: 'CardFooter',
                    children: [
                      {
                        id: 'n30',
                        kind: 'component',
                        story: 'shadcn-button--default',
                        name: 'Button',
                        props: {
                          variant: 'outline',
                        },
                        children: [
                          {
                            id: 'n31',
                            kind: 'text',
                            text: 'Cancel',
                          },
                        ],
                      },
                      {
                        id: 'n32',
                        kind: 'component',
                        story: 'shadcn-button--default',
                        name: 'Button',
                        children: [
                          {
                            id: 'n33',
                            kind: 'text',
                            text: 'Save changes',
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
            add: ['mx-auto', 'flex', 'w-full', 'max-w-xl', 'flex-col', 'gap-6', 'py-8'],
          },
        },
        {
          selector: '[data-se-node="n13"]',
          tag: 'div',
          label: 'CardContent',
          classes: {
            add: ['flex', 'flex-col', 'gap-4'],
          },
        },
        {
          selector: '[data-se-node="n14"]',
          tag: 'div',
          label: 'div "Email digest"',
          classes: {
            add: ['flex', 'items-center', 'justify-between'],
          },
        },
        {
          selector: '[data-se-node="n18"]',
          tag: 'div',
          label: 'div "Product updates"',
          classes: {
            add: ['flex', 'items-center', 'justify-between'],
          },
        },
        {
          selector: '[data-se-node="n23"]',
          tag: 'div',
          label: 'div "Storage"',
          classes: {
            add: ['grid', 'gap-2'],
          },
        },
        {
          selector: '[data-se-node="n27"]',
          tag: 'p',
          label: 'p "Usage"',
          classes: {
            add: ['text-xs', 'text-muted-foreground'],
          },
        },
        {
          selector: '[data-se-node="n29"]',
          tag: 'div',
          label: 'CardFooter',
          classes: {
            add: ['justify-end', 'gap-2'],
          },
        },
      ],
    },
  },
};
