import type { Meta, StoryObj } from '@storybook/react-vite';
import { Badge } from '@radix-ui/themes';

const meta = {
  title: 'Radix/Badge',
  component: Badge,
  // Written by hand: this is what makes the props inspector offer a select
  argTypes: {
    variant: { control: 'select', options: ['solid', 'soft', 'surface', 'outline'] },
    color: { control: 'select', options: ['indigo', 'green', 'red', 'amber', 'gray'] },
    size: { control: 'select', options: ['1', '2', '3'] },
  },
} satisfies Meta<typeof Badge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: { variant: 'soft', color: 'indigo', size: '1', children: 'New' },
};
