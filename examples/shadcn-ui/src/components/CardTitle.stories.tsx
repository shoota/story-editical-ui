import type { Meta, StoryObj } from '@storybook/react-vite';
import { CardTitle } from './ui/card';

const meta = {
  title: 'shadcn/Card Title',
  component: CardTitle,
  args: { children: 'Card title' },
} satisfies Meta<typeof CardTitle>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
