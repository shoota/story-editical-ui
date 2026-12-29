import type { Meta, StoryObj } from '@storybook/react-vite';
import { CardHeader } from './ui/card';

const meta = {
  title: 'shadcn/Card Header',
  component: CardHeader,
  args: { children: 'Card header' },
} satisfies Meta<typeof CardHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
