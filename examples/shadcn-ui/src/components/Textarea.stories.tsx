import type { Meta, StoryObj } from '@storybook/react-vite';
import { Textarea } from './ui/textarea';

const meta = {
  title: 'shadcn/Textarea',
  component: Textarea,
  argTypes: { disabled: { control: 'boolean' } },
  args: { placeholder: 'Write a message' },
} satisfies Meta<typeof Textarea>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Disabled: Story = { args: { disabled: true } };
