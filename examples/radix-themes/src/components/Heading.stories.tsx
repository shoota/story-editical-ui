import type { Meta, StoryObj } from '@storybook/react-vite';
import { Heading } from '@radix-ui/themes';

const meta = {
  title: 'Radix/Heading',
  component: Heading,
  argTypes: {
    as: { control: 'select', options: ['h1', 'h2', 'h3', 'h4'] },
    size: { control: 'select', options: ['1', '2', '3', '4', '5', '6', '7', '8', '9'] },
  },
} satisfies Meta<typeof Heading>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: { as: 'h2', size: '6', children: 'Heading' },
};
