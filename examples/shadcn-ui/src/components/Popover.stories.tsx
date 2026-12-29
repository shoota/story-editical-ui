import type { Meta, StoryObj } from '@storybook/react-vite';
import { Button } from './ui/button';
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from './ui/popover';

// A popover is drawn in a portal, in the body and outside the story's root
const meta = {
  title: 'shadcn/Popover',
  component: Popover,
  render: (args) => (
    <div className="flex h-60 items-start justify-center">
      <Popover {...args}>
        <PopoverTrigger asChild>
          <Button variant="outline">Open popover</Button>
        </PopoverTrigger>
        <PopoverContent>
          <PopoverHeader>
            <PopoverTitle>Dimensions</PopoverTitle>
            <PopoverDescription>Set the dimensions for the layer.</PopoverDescription>
          </PopoverHeader>
        </PopoverContent>
      </Popover>
    </div>
  ),
} satisfies Meta<typeof Popover>;

export default meta;
type Story = StoryObj<typeof meta>;

// Controlled, so that nothing closes it: a click outside it, or the focus leaving it (the manager takes
// the focus), would close one that is only open at first
export const Open: Story = { args: { open: true } };

export const Closed: Story = { args: { defaultOpen: false } };
