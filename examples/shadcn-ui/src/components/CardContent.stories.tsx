import type { Meta, StoryObj } from '@storybook/react-vite';
import { CardContent } from './ui/card';

const meta = {
  title: 'shadcn/Card Content',
  component: CardContent,
  args: { children: 'Card content' },
} satisfies Meta<typeof CardContent>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
