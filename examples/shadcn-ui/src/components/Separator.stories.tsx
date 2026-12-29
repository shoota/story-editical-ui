import type { Meta, StoryObj } from '@storybook/react-vite';
import { Separator } from './ui/separator';

const meta = {
  title: 'shadcn/Separator',
  component: Separator,
  argTypes: { orientation: { control: 'select', options: ['horizontal', 'vertical'] } },
  args: {},
} satisfies Meta<typeof Separator>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
