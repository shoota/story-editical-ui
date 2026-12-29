import type { Meta, StoryObj } from '@storybook/react-vite';
import { CardDescription } from './ui/card';

const meta = {
  title: 'shadcn/Card Description',
  component: CardDescription,
  args: { children: 'A short description under the title.' },
} satisfies Meta<typeof CardDescription>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
