import type { Meta, StoryObj } from '@storybook/react-vite';
import { Callout } from '@radix-ui/themes';

// Radix Themes components made of parts (`Callout.Root`, `Callout.Text`) are used as members of a
// namespace. The story file's `meta.component` and its import are what the export reads
const meta = {
  title: 'Radix/Callout/Root',
  component: Callout.Root,
  argTypes: {
    color: { control: 'select', options: ['indigo', 'green', 'red', 'amber'] },
    variant: { control: 'select', options: ['soft', 'surface', 'outline'] },
  },
} satisfies Meta<typeof Callout.Root>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: { color: 'indigo', variant: 'soft' },
  render: (args) => (
    <Callout.Root {...args}>
      <Callout.Text>Callout text</Callout.Text>
    </Callout.Root>
  ),
};
