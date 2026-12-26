import type { Meta, StoryObj } from '@storybook/react-vite';
import { Callout } from '@radix-ui/themes';

const meta = {
  title: 'Radix/Callout/Text',
  component: Callout.Text,
} satisfies Meta<typeof Callout.Text>;

export default meta;
type Story = StoryObj<typeof meta>;

// A part is shown inside its parent, so it has something to be drawn in
export const Default: Story = {
  args: { children: 'Callout text' },
  render: (args) => (
    <Callout.Root>
      <Callout.Text {...args} />
    </Callout.Root>
  ),
};
