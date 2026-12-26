import type { Meta, StoryObj } from '@storybook/react-vite';
import { Button } from '@radix-ui/themes';

// No `argTypes` on purpose. The package ships compiled code, so Storybook has no docs for its
// props, and the props inspector types each one by its value (a text field) instead of offering
// the choices. `Badge` shows the same component family with `argTypes` written by hand.
const meta = {
  title: 'Radix/Button',
  component: Button,
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Solid: Story = {
  args: { variant: 'solid', size: '2', children: 'Button' },
};

export const Soft: Story = {
  args: { variant: 'soft', size: '2', children: 'Button' },
};
