import type { Meta, StoryObj } from '@storybook/react-vite';
import { Label } from './ui/label';

const meta = {
  title: 'shadcn/Label',
  component: Label,
  args: { children: 'Email' },
} satisfies Meta<typeof Label>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
