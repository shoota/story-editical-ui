import type { Meta, StoryObj } from '@storybook/react-vite';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from './ui/card';

// `Card` and each of its parts have a story, so that a design page can name them and nest them
const meta = {
  title: 'shadcn/Card',
  component: Card,
  argTypes: { size: { control: 'select', options: ['default', 'sm'] } },
  render: (args) => (
    <Card {...args} className="max-w-sm">
      <CardHeader>
        <CardTitle>Project settings</CardTitle>
        <CardDescription>Rename the project or change who can see it.</CardDescription>
      </CardHeader>
      <CardContent>Only members of the workspace can open this project.</CardContent>
      <CardFooter>
        <Button size="sm">Save</Button>
      </CardFooter>
    </Card>
  ),
} satisfies Meta<typeof Card>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Small: Story = { args: { size: 'sm' } };
