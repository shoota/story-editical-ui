// Three plans on one design page: the same `Card` parts, three times, with one card made to stand out by a class
export default {
  title: 'Screens/Pricing',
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
                tag: 'h1',
                name: 'Heading',
                children: [
                  {
                    id: 'n3',
                    kind: 'text',
                    text: 'Pricing',
                  },
                ],
              },
              {
                id: 'n4',
                kind: 'element',
                tag: 'p',
                name: 'Intro',
                children: [
                  {
                    id: 'n5',
                    kind: 'text',
                    text: 'Start free and upgrade when your team grows.',
                  },
                ],
              },
              {
                id: 'n6',
                kind: 'element',
                tag: 'div',
                name: 'Plans',
                children: [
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
                                text: 'Free',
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
                                text: 'For trying things out',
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
                            tag: 'p',
                            name: 'Price',
                            children: [
                              {
                                id: 'n15',
                                kind: 'text',
                                text: '$0',
                              },
                            ],
                          },
                          {
                            id: 'n16',
                            kind: 'element',
                            tag: 'ul',
                            name: 'Features',
                            children: [
                              {
                                id: 'n17',
                                kind: 'element',
                                tag: 'li',
                                children: [
                                  {
                                    id: 'n18',
                                    kind: 'text',
                                    text: '1 project',
                                  },
                                ],
                              },
                              {
                                id: 'n19',
                                kind: 'element',
                                tag: 'li',
                                children: [
                                  {
                                    id: 'n20',
                                    kind: 'text',
                                    text: 'Community support',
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
                            props: {
                              variant: 'outline',
                            },
                            children: [
                              {
                                id: 'n23',
                                kind: 'text',
                                text: 'Get started',
                              },
                            ],
                          },
                        ],
                      },
                    ],
                  },
                  {
                    id: 'n24',
                    kind: 'component',
                    story: 'shadcn-card--default',
                    name: 'Card',
                    children: [
                      {
                        id: 'n25',
                        kind: 'component',
                        story: 'shadcn-card-header--default',
                        name: 'CardHeader',
                        children: [
                          {
                            id: 'n26',
                            kind: 'component',
                            story: 'shadcn-badge--default',
                            name: 'Badge',
                            children: [
                              {
                                id: 'n27',
                                kind: 'text',
                                text: 'Most popular',
                              },
                            ],
                          },
                          {
                            id: 'n28',
                            kind: 'component',
                            story: 'shadcn-card-title--default',
                            name: 'CardTitle',
                            children: [
                              {
                                id: 'n29',
                                kind: 'text',
                                text: 'Pro',
                              },
                            ],
                          },
                          {
                            id: 'n30',
                            kind: 'component',
                            story: 'shadcn-card-description--default',
                            name: 'CardDescription',
                            children: [
                              {
                                id: 'n31',
                                kind: 'text',
                                text: 'For growing teams',
                              },
                            ],
                          },
                        ],
                      },
                      {
                        id: 'n32',
                        kind: 'component',
                        story: 'shadcn-card-content--default',
                        name: 'CardContent',
                        children: [
                          {
                            id: 'n33',
                            kind: 'element',
                            tag: 'p',
                            name: 'Price',
                            children: [
                              {
                                id: 'n34',
                                kind: 'text',
                                text: '$12',
                              },
                            ],
                          },
                          {
                            id: 'n35',
                            kind: 'element',
                            tag: 'ul',
                            name: 'Features',
                            children: [
                              {
                                id: 'n36',
                                kind: 'element',
                                tag: 'li',
                                children: [
                                  {
                                    id: 'n37',
                                    kind: 'text',
                                    text: 'Unlimited projects',
                                  },
                                ],
                              },
                              {
                                id: 'n38',
                                kind: 'element',
                                tag: 'li',
                                children: [
                                  {
                                    id: 'n39',
                                    kind: 'text',
                                    text: 'Email support',
                                  },
                                ],
                              },
                              {
                                id: 'n40',
                                kind: 'element',
                                tag: 'li',
                                children: [
                                  {
                                    id: 'n41',
                                    kind: 'text',
                                    text: 'Shared libraries',
                                  },
                                ],
                              },
                            ],
                          },
                        ],
                      },
                      {
                        id: 'n42',
                        kind: 'component',
                        story: 'shadcn-card-footer--default',
                        name: 'CardFooter',
                        children: [
                          {
                            id: 'n43',
                            kind: 'component',
                            story: 'shadcn-button--default',
                            name: 'Button',
                            children: [
                              {
                                id: 'n44',
                                kind: 'text',
                                text: 'Get started',
                              },
                            ],
                          },
                        ],
                      },
                    ],
                  },
                  {
                    id: 'n45',
                    kind: 'component',
                    story: 'shadcn-card--default',
                    name: 'Card',
                    children: [
                      {
                        id: 'n46',
                        kind: 'component',
                        story: 'shadcn-card-header--default',
                        name: 'CardHeader',
                        children: [
                          {
                            id: 'n47',
                            kind: 'component',
                            story: 'shadcn-card-title--default',
                            name: 'CardTitle',
                            children: [
                              {
                                id: 'n48',
                                kind: 'text',
                                text: 'Team',
                              },
                            ],
                          },
                          {
                            id: 'n49',
                            kind: 'component',
                            story: 'shadcn-card-description--default',
                            name: 'CardDescription',
                            children: [
                              {
                                id: 'n50',
                                kind: 'text',
                                text: 'For larger organizations',
                              },
                            ],
                          },
                        ],
                      },
                      {
                        id: 'n51',
                        kind: 'component',
                        story: 'shadcn-card-content--default',
                        name: 'CardContent',
                        children: [
                          {
                            id: 'n52',
                            kind: 'element',
                            tag: 'p',
                            name: 'Price',
                            children: [
                              {
                                id: 'n53',
                                kind: 'text',
                                text: '$48',
                              },
                            ],
                          },
                          {
                            id: 'n54',
                            kind: 'element',
                            tag: 'ul',
                            name: 'Features',
                            children: [
                              {
                                id: 'n55',
                                kind: 'element',
                                tag: 'li',
                                children: [
                                  {
                                    id: 'n56',
                                    kind: 'text',
                                    text: 'Everything in Pro',
                                  },
                                ],
                              },
                              {
                                id: 'n57',
                                kind: 'element',
                                tag: 'li',
                                children: [
                                  {
                                    id: 'n58',
                                    kind: 'text',
                                    text: 'Single sign-on',
                                  },
                                ],
                              },
                              {
                                id: 'n59',
                                kind: 'element',
                                tag: 'li',
                                children: [
                                  {
                                    id: 'n60',
                                    kind: 'text',
                                    text: 'Audit log',
                                  },
                                ],
                              },
                            ],
                          },
                        ],
                      },
                      {
                        id: 'n61',
                        kind: 'component',
                        story: 'shadcn-card-footer--default',
                        name: 'CardFooter',
                        children: [
                          {
                            id: 'n62',
                            kind: 'component',
                            story: 'shadcn-button--default',
                            name: 'Button',
                            props: {
                              variant: 'outline',
                            },
                            children: [
                              {
                                id: 'n63',
                                kind: 'text',
                                text: 'Get started',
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
        ],
      },
      overrides: [
        {
          selector: '[data-se-node="n1"]',
          tag: 'div',
          label: 'div "Page"',
          classes: {
            add: ['mx-auto', 'w-full', 'max-w-4xl', 'py-8'],
          },
        },
        {
          selector: '[data-se-node="n2"]',
          tag: 'h1',
          label: 'h1 "Heading"',
          classes: {
            add: ['text-2xl', 'font-semibold'],
          },
        },
        {
          selector: '[data-se-node="n4"]',
          tag: 'p',
          label: 'p "Intro"',
          classes: {
            add: ['text-muted-foreground'],
          },
        },
        {
          selector: '[data-se-node="n6"]',
          tag: 'div',
          label: 'div "Plans"',
          classes: {
            add: ['mt-6', 'grid', 'gap-6', 'md:grid-cols-3'],
          },
        },
        {
          selector: '[data-se-node="n14"]',
          tag: 'p',
          label: 'p "Price"',
          classes: {
            add: ['text-3xl', 'font-bold'],
          },
        },
        {
          selector: '[data-se-node="n16"]',
          tag: 'ul',
          label: 'ul "Features"',
          classes: {
            add: ['mt-4', 'flex', 'flex-col', 'gap-1', 'text-sm', 'text-muted-foreground'],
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
          tag: 'div',
          label: 'Card',
          classes: {
            add: ['ring-2', 'ring-primary'],
          },
        },
        {
          selector: '[data-se-node="n25"]',
          tag: 'div',
          label: 'CardHeader',
          classes: {
            add: ['gap-2'],
          },
        },
        {
          selector: '[data-se-node="n33"]',
          tag: 'p',
          label: 'p "Price"',
          classes: {
            add: ['text-3xl', 'font-bold'],
          },
        },
        {
          selector: '[data-se-node="n35"]',
          tag: 'ul',
          label: 'ul "Features"',
          classes: {
            add: ['mt-4', 'flex', 'flex-col', 'gap-1', 'text-sm', 'text-muted-foreground'],
          },
        },
        {
          selector: '[data-se-node="n43"]',
          tag: 'button',
          label: 'Button',
          classes: {
            add: ['w-full'],
          },
        },
        {
          selector: '[data-se-node="n52"]',
          tag: 'p',
          label: 'p "Price"',
          classes: {
            add: ['text-3xl', 'font-bold'],
          },
        },
        {
          selector: '[data-se-node="n54"]',
          tag: 'ul',
          label: 'ul "Features"',
          classes: {
            add: ['mt-4', 'flex', 'flex-col', 'gap-1', 'text-sm', 'text-muted-foreground'],
          },
        },
        {
          selector: '[data-se-node="n62"]',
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
