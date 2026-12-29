import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from './ui/select';

// A select's list is drawn in a portal, in the body and outside the story's root
const meta = {
  title: 'shadcn/Select',
  component: Select,
  args: { defaultValue: 'banana' },
  render: (args) => (
    <div className="flex h-72 items-start">
      <Select {...args}>
        <SelectTrigger className="w-[180px]" aria-label="Fruit">
          <SelectValue placeholder="Select a fruit" />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectLabel>Fruits</SelectLabel>
            <SelectItem value="apple">Apple</SelectItem>
            <SelectItem value="banana">Banana</SelectItem>
            <SelectItem value="blueberry">Blueberry</SelectItem>
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  ),
} satisfies Meta<typeof Select>;

export default meta;
type Story = StoryObj<typeof meta>;

// Controlled, so that nothing closes it: a click outside it, or the focus leaving it (the manager takes
// the focus), would close one that is only open at first
export const Open: Story = { args: { open: true } };

export const Closed: Story = { args: { defaultOpen: false } };
