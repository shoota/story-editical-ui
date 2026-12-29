import type { Meta, StoryObj } from '@storybook/react-vite';
import { Badge } from './components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './components/ui/card';

// The page the sample site opens on: what it is and what to try. It is a plain story, written
// with the same components as the rest
const meta = {
  title: 'Introduction',
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const Welcome: Story = {
  render: () => (
    <div className="mx-auto flex max-w-2xl flex-col gap-4 py-6">
      <div className="flex flex-col gap-2">
        <Badge variant="secondary" className="w-fit">
          Sample site
        </Badge>
        <h1 className="text-2xl font-semibold">Story Editor on shadcn/ui</h1>
        <p className="text-muted-foreground">
          A Storybook of shadcn/ui components, with the Story Editor addon on it. The editor changes
          a story the way a design tool changes a frame: you pick an element and change its text,
          its spacing, its classes or its tokens, and the canvas follows.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Try it</CardTitle>
          <CardDescription>Three minutes, no install.</CardDescription>
        </CardHeader>
        <CardContent>
          <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm">
            <li>
              Open <strong>Screens / Pricing</strong> in the sidebar. Each screen is a design page:
              a document of shadcn/ui components and plain elements.
            </li>
            <li>
              Open the <strong>Story Editor</strong> tab of the panel and turn on{' '}
              <strong>Edit mode</strong>, in the toolbar or at the top of the panel.
            </li>
            <li>
              Click an element on the canvas. Change its text, give it a spacing from the scale, a
              color from a token such as <code>--primary</code>, or a class.
            </li>
            <li>
              Switch the <strong>Theme</strong> in the toolbar to see the dark palette.
            </li>
          </ol>
        </CardContent>
      </Card>
      <Card size="sm">
        <CardHeader>
          <CardTitle>What this page cannot do</CardTitle>
          <CardDescription>It is a static site, with no dev server behind it.</CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            Edits stay in your browser. Saving to the story files, the AI agent and the optional
            checks (contrast, accessibility, token lint, the theme matrix and the rest) need{' '}
            <code>npm run storybook:shadcn</code> on your machine.
          </p>
        </CardContent>
      </Card>
    </div>
  ),
};
