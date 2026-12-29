import type { Meta, StoryObj } from '@storybook/react-vite';
import { Input } from './ui/input';

const meta = {
  title: 'shadcn/Input',
  component: Input,
  argTypes: {
    type: { control: 'select', options: ['text', 'email', 'password', 'number', 'search'] },
    disabled: { control: 'boolean' },
  },
  args: { placeholder: 'name@example.com' },
} satisfies Meta<typeof Input>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Email: Story = { args: { type: 'email' } };

export const Disabled: Story = { args: { disabled: true } };
