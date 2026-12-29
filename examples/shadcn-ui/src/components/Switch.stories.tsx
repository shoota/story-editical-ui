import type { Meta, StoryObj } from '@storybook/react-vite';
import { Switch } from './ui/switch';

const meta = {
  title: 'shadcn/Switch',
  component: Switch,
  argTypes: {
    size: { control: 'select', options: ['default', 'sm'] },
    disabled: { control: 'boolean' },
    defaultChecked: { control: 'boolean' },
  },
  args: {},
} satisfies Meta<typeof Switch>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const On: Story = { args: { defaultChecked: true } };

export const Small: Story = { args: { size: 'sm' } };
