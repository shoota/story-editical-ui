import type { Meta, StoryObj } from '@storybook/react-vite';
import { Text } from '@radix-ui/themes';

const meta = {
  title: 'Radix/Text',
  component: Text,
  argTypes: {
    size: { control: 'select', options: ['1', '2', '3', '4', '5'] },
    weight: { control: 'select', options: ['light', 'regular', 'medium', 'bold'] },
  },
} satisfies Meta<typeof Text>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: { as: 'p', size: '3', children: 'Text' },
};
