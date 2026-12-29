import type { Meta, StoryObj } from '@storybook/react-vite';
import { CardFooter } from './ui/card';

const meta = {
  title: 'shadcn/Card Footer',
  component: CardFooter,
  args: { children: 'Card footer' },
} satisfies Meta<typeof CardFooter>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
