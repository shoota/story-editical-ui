import type { Meta, StoryObj } from '@storybook/react-vite';
import { Button } from './ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './ui/tooltip';

// A tooltip is drawn in a portal, in the body and outside the story's root
const meta = {
  title: 'shadcn/Tooltip',
  component: Tooltip,
  render: (args) => (
    <TooltipProvider>
      <div className="flex h-24 items-end justify-center">
        <Tooltip {...args}>
          <TooltipTrigger asChild>
            <Button variant="outline">Hover</Button>
          </TooltipTrigger>
          <TooltipContent>Add to library</TooltipContent>
        </Tooltip>
      </div>
    </TooltipProvider>
  ),
} satisfies Meta<typeof Tooltip>;

export default meta;
type Story = StoryObj<typeof meta>;

// Controlled, so that nothing closes it: a click outside it, or the focus leaving it (the manager takes
// the focus), would close one that is only open at first
export const Open: Story = { args: { open: true } };

export const Closed: Story = { args: { defaultOpen: false } };
