import type { Meta, StoryObj } from '@storybook/react-vite';
import { ProfileCard } from './ProfileCard';

const meta = {
  title: 'Example/ProfileCard',
  component: ProfileCard,
  argTypes: {
    tags: { control: 'object', description: 'Short labels under the bio' },
    isNew: { control: 'boolean', description: 'Shows the NEW badge' },
  },
} satisfies Meta<typeof ProfileCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    name: 'Jane Cooper',
    role: 'Frontend Engineer',
    bio: 'Maintains the design system and Storybook.',
    tags: ['React', 'TypeScript', 'Storybook'],
  },
};

export const NewMember: Story = {
  name: 'New member',
  args: {
    ...Default.args,
    name: 'Alex Morgan',
    isNew: true,
  },
};
