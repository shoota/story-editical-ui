import type { Meta, StoryObj } from '@storybook/react-vite';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from './ui/dialog';

// A dialog is drawn in a portal, in the body and outside the story's root: the story opens it, so
// that there is something to select and edit
const meta = {
  title: 'shadcn/Dialog',
  component: Dialog,
  render: (args) => (
    <Dialog {...args}>
      <DialogTrigger asChild>
        <Button variant="outline">Edit profile</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit profile</DialogTitle>
          <DialogDescription>
            Make changes to your profile here. Save when you are done.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="submit">Save changes</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ),
} satisfies Meta<typeof Dialog>;

export default meta;
type Story = StoryObj<typeof meta>;

// Controlled, so that nothing closes it: a click outside it, or the focus leaving it (the manager takes
// the focus), would close one that is only open at first
export const Open: Story = { args: { open: true } };

export const Closed: Story = { args: { defaultOpen: false } };
