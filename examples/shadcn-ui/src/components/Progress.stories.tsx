import type { Meta, StoryObj } from '@storybook/react-vite';
import { Progress } from './ui/progress';

const meta = {
  title: 'shadcn/Progress',
  component: Progress,
  argTypes: { value: { control: { type: 'range', min: 0, max: 100, step: 5 } } },
  args: { value: 60 },
} satisfies Meta<typeof Progress>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Done: Story = { args: { value: 100 } };
