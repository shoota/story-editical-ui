import type { Meta, StoryObj } from '@storybook/react-vite';
import { AlertTitle } from './ui/alert';

const meta = {
  title: 'shadcn/Alert Title',
  component: AlertTitle,
  args: { children: 'Heads up' },
} satisfies Meta<typeof AlertTitle>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
