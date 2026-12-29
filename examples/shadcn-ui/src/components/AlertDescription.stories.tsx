import type { Meta, StoryObj } from '@storybook/react-vite';
import { AlertDescription } from './ui/alert';

const meta = {
  title: 'shadcn/Alert Description',
  component: AlertDescription,
  args: { children: 'You can add components to your app with the CLI.' },
} satisfies Meta<typeof AlertDescription>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
