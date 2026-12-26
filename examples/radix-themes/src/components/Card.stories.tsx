import type { Meta, StoryObj } from '@storybook/react-vite';
import { Card, Text } from '@radix-ui/themes';

const meta = {
  title: 'Radix/Card',
  component: Card,
  argTypes: {
    size: { control: 'select', options: ['1', '2', '3', '4', '5'] },
    variant: { control: 'select', options: ['surface', 'classic', 'ghost'] },
  },
} satisfies Meta<typeof Card>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: { size: '2', variant: 'surface' },
  render: (args) => (
    <Card {...args}>
      <Text as="p">A card holds whatever it is given.</Text>
    </Card>
  ),
};
